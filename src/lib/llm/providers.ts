import "server-only";
import { z } from "zod";

export type LlmImage = { mime: string; base64: string };
export type LlmRequest = { system: string; text: string; images?: LlmImage[] };

export class LlmError extends Error {
  constructor(
    message: string,
    /** True when every provider was out of quota or unreachable (worth retrying later). */
    public unavailable = false,
  ) {
    super(message);
  }
}

class ProviderError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

type Provider = {
  name: string;
  model: string;
  call: (req: LlmRequest, jsonSchema: unknown) => Promise<string>;
};

const TIMEOUT_MS = 45_000;
const DEFAULT_GEMINI_MODELS = "gemini-flash-latest,gemini-flash-lite-latest";

const RETRY_DELAYS_MS = [2000, 6000];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * POSTs JSON, retrying with backoff when the provider is briefly overloaded
 * (HTTP 500/502/503/504 or a dropped connection). Free tiers return 503
 * "high demand" often, and it usually clears within seconds. A 429 is a
 * quota limit, not a blip, so it is not retried here.
 */
async function post(url: string, headers: Record<string, string>, body: unknown) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await postOnce(url, headers, body);
    } catch (err) {
      const status = err instanceof ProviderError ? err.status : 0;
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      const overloaded = !timedOut && (status === 0 || (status >= 500 && status <= 504));
      if (!overloaded || attempt >= RETRY_DELAYS_MS.length) throw err;
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
}

async function postOnce(url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new ProviderError(`HTTP ${res.status} ${detail}`, res.status);
  }
  return res.json();
}

function gemini(apiKey: string, model: string): Provider {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const call = async (req: LlmRequest, jsonSchema: unknown, withSchema: boolean): Promise<string> => {
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [
        {
          role: "user",
          parts: [
            ...(req.images ?? []).map((img) => ({ inlineData: { mimeType: img.mime, data: img.base64 } })),
            { text: req.text },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: "application/json",
        ...(withSchema ? { responseJsonSchema: jsonSchema } : {}),
      },
    };
    const data = await post(url, { "x-goog-api-key": apiKey }, body);
    const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("");
    if (!text) {
      const why = data?.promptFeedback?.blockReason ?? data?.candidates?.[0]?.finishReason ?? "empty response";
      throw new ProviderError(`No content returned (${why})`, 422);
    }
    return text;
  };
  return {
    name: "gemini",
    model,
    async call(req, jsonSchema) {
      try {
        return await call(req, jsonSchema, true);
      } catch (err) {
        // A 400 usually means the schema used a keyword this model rejects.
        // The schema is also spelled out in the prompt, so retry without it.
        if (err instanceof ProviderError && err.status === 400) return call(req, jsonSchema, false);
        throw err;
      }
    },
  };
}

function openAiCompatible(name: string, baseUrl: string, apiKey: string, model: string): Provider {
  return {
    name,
    model,
    async call(req) {
      const data = await post(
        `${baseUrl}/chat/completions`,
        { authorization: `Bearer ${apiKey}` },
        {
          model,
          temperature: 0.4,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: req.system },
            {
              role: "user",
              content: [
                { type: "text", text: req.text },
                ...(req.images ?? []).map((img) => ({
                  type: "image_url",
                  image_url: { url: `data:${img.mime};base64,${img.base64}` },
                })),
              ],
            },
          ],
        },
      );
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text) throw new ProviderError("No content returned", 422);
      return text;
    },
  };
}

/** Providers in priority order. A fallback is used only when its key AND model are set. */
function providers(): Provider[] {
  const env = process.env;
  const list: Provider[] = [];
  if (env.GEMINI_API_KEY) {
    // GEMINI_MODEL may list several models, comma separated. The free tier's
    // daily quota is counted per model, so when one runs out the next is used.
    const models = (env.GEMINI_MODEL || DEFAULT_GEMINI_MODELS)
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean);
    for (const model of models) list.push(gemini(env.GEMINI_API_KEY, model));
  }
  if (env.GROQ_API_KEY && env.GROQ_VISION_MODEL) {
    list.push(openAiCompatible("groq", "https://api.groq.com/openai/v1", env.GROQ_API_KEY, env.GROQ_VISION_MODEL));
  }
  if (env.OPENROUTER_API_KEY && env.OPENROUTER_VISION_MODEL) {
    list.push(
      openAiCompatible("openrouter", "https://openrouter.ai/api/v1", env.OPENROUTER_API_KEY, env.OPENROUTER_VISION_MODEL),
    );
  }
  return list;
}

function parseJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("Response was not JSON");
  }
}

/**
 * Asks for JSON matching `schema`, trying each configured provider in turn.
 * The result is always validated with Zod before it is returned.
 */
export async function generateJson<T>(
  schema: z.ZodType<T>,
  req: LlmRequest,
  /**
   * Schema shown to the model, when it should be stricter than the one used
   * to parse the answer (e.g. every field required, so the model fills them
   * all, while a "rejected" answer with junk in the other fields still parses).
   */
  askSchema: z.ZodType = schema,
): Promise<{ data: T; model: string }> {
  const list = providers();
  if (list.length === 0) {
    throw new LlmError("No AI provider is configured. Set GEMINI_API_KEY in .env.local.", true);
  }
  const jsonSchema = z.toJSONSchema(askSchema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  delete jsonSchema.$schema;
  const text = `${req.text}\n\nReply with a single JSON object matching this JSON Schema:\n${JSON.stringify(jsonSchema)}`;

  let allUnavailable = true;
  const failures: string[] = [];
  for (const provider of list) {
    try {
      const raw = await provider.call({ ...req, text }, jsonSchema);
      const parsed = schema.safeParse(parseJson(raw));
      if (parsed.success) return { data: parsed.data, model: `${provider.name}:${provider.model}` };
      allUnavailable = false;
      failures.push(`${provider.name}: response did not match the schema (${parsed.error.issues[0]?.message})`);
    } catch (err) {
      const status = err instanceof ProviderError ? err.status : 0;
      const transient = status === 0 || status === 429 || status >= 500 || status === 401 || status === 403;
      if (!transient) allUnavailable = false;
      failures.push(`${provider.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  console.error("[llm] all providers failed:", failures.join(" | "));
  throw new LlmError(
    allUnavailable
      ? "The AI service is busy or out of free quota right now. Please try again in a little while."
      : "The AI gave an answer we could not use. Please try again.",
    allUnavailable,
  );
}
