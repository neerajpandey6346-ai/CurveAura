import "server-only";
import type { User } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { supabaseConfigured } from "./supabase/env";
import { createSessionClient } from "./supabase/server";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export type IdContext = { params: Promise<{ id: string }> };

const uuid = z.string().uuid();
export async function idParam(ctx: IdContext) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new ApiError(404, "Not found.");
  return id;
}

export async function jsonBody<T>(req: NextRequest, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "Invalid request body.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ApiError(400, `Invalid ${issue?.path.join(".") || "request"}: ${issue?.message ?? "bad value"}`);
  }
  return parsed.data;
}

/**
 * Wraps a route handler: requires a signed-in user, turns thrown ApiErrors
 * into JSON error responses, and hides unexpected error details.
 */
export function route<C = unknown>(
  handler: (req: NextRequest, user: User, ctx: C) => Promise<Response | object>,
) {
  return async (req: NextRequest, ctx: C) => {
    try {
      if (!supabaseConfigured) throw new ApiError(503, "The server is not configured yet (missing Supabase keys).");
      const supabase = await createSessionClient();
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new ApiError(401, "Please log in.");
      const out = await handler(req, data.user, ctx);
      return out instanceof Response ? out : NextResponse.json(out);
    } catch (err) {
      if (err instanceof ApiError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      console.error(`[api] ${req.method} ${req.nextUrl.pathname}`, err);
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  };
}

/** Fails loudly on a database error instead of silently continuing. */
export function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`Database error: ${res.error.message}`);
  return res.data;
}
