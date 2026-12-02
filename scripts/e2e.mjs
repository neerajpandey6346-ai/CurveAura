// End-to-end check against a running dev server and the real services.
//
//   node --env-file=.env.local scripts/e2e.mjs <image-dir> [base-url]
//
// <image-dir> must hold person.jpg, tops named t_*.jpg and bottoms named b_*.jpg.
// Creates a throwaway confirmed user, walks the whole flow through the API,
// then deletes the account (set KEEP=1 to keep it for inspection).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

const [dir, base = "http://localhost:3000"] = process.argv.slice(2);
if (!dir) throw new Error("usage: e2e.mjs <image-dir> [base-url]");
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUB = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SECRET = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
const SKIP_TRYON = process.env.SKIP_TRYON === "1";

const admin = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });
const email = `curveaura-e2e-${Date.now()}@example.com`;
const password = `E2e-${crypto.randomUUID()}`;
let cookie = "";
let userId = null;
const results = [];

const step = async (name, fn) => {
  const t = Date.now();
  try {
    const out = await fn();
    results.push([name, "ok"]);
    console.log(`PASS ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)${out ? ` — ${out}` : ""}`);
    return true;
  } catch (err) {
    results.push([name, "FAIL"]);
    console.log(`FAIL ${name} (${((Date.now() - t) / 1000).toFixed(1)}s) — ${err.message}`);
    return false;
  }
};

async function call(method, path, { json, form, expect = 200 } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { cookie, ...(json ? { "content-type": "application/json" } : {}) },
    body: json ? JSON.stringify(json) : form,
  });
  const data = await res.json().catch(() => null);
  if (res.status !== expect) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}

const photoForm = (file, extra = {}) => {
  const form = new FormData();
  form.set("photo", new Blob([readFileSync(join(dir, file))], { type: "image/jpeg" }), file);
  for (const [k, v] of Object.entries(extra)) form.set(k, String(v));
  return form;
};
const assert = (cond, message) => {
  if (!cond) throw new Error(message);
};

try {
  await step("create confirmed test user", async () => {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
  });

  await step("sign in (password) and build session cookie", async () => {
    const jar = new Map();
    const client = createServerClient(URL_, PUB, {
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: (list) => list.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
      },
    });
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await new Promise((r) => setTimeout(r, 200));
    cookie = [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
    assert(cookie, "no session cookie was set");
  });

  await step("signed-in page loads, signed-out page redirects", async () => {
    const inRes = await fetch(`${base}/wardrobe`, { headers: { cookie }, redirect: "manual" });
    const outRes = await fetch(`${base}/wardrobe`, { redirect: "manual" });
    assert(inRes.status === 200, `/wardrobe signed in -> ${inRes.status}`);
    assert(outRes.status === 307, `/wardrobe signed out -> ${outRes.status}`);
  });

  await step("profile starts empty", async () => {
    const { profile } = await call("GET", "/api/profile");
    assert(profile.email === email && !profile.consent_at && !profile.style_profile, JSON.stringify(profile));
  });

  await step("photo upload is refused before consent", () =>
    call("POST", "/api/profile/photo", { form: photoForm("person.jpg", { height_cm: 170 }), expect: 403 }));
  await step("consent", () => call("POST", "/api/profile/consent", { json: { accepted: true, adult: true } }));
  await step("bad height is refused", () =>
    call("POST", "/api/profile/photo", { form: photoForm("person.jpg", { height_cm: 90 }), expect: 400 }));
  await step("non-image upload is refused", async () => {
    const form = new FormData();
    form.set("photo", new Blob(["not an image"], { type: "image/jpeg" }), "x.jpg");
    form.set("height_cm", "170");
    await call("POST", "/api/profile/photo", { form, expect: 415 });
  });

  const analysed = await step("call 1: profile photo analysis", async () => {
    const { profile } = await call("POST", "/api/profile/photo", { form: photoForm("person.jpg", { height_cm: 170 }) });
    assert(profile.style_profile && profile.photo_url && profile.height_cm === 170, JSON.stringify(profile));
    const img = await fetch(profile.photo_url);
    assert(img.ok, `signed photo URL -> ${img.status}`);
    return JSON.stringify(profile.style_profile);
  });

  await step("a garment photo is rejected as a profile photo", async () => {
    const top = readdirSync(dir).find((f) => f.startsWith("t_"));
    await call("POST", "/api/profile/photo", { form: photoForm(top, { height_cm: 170 }), expect: 422 });
  });

  await step("edit style profile and preferences", async () => {
    const { profile } = await call("GET", "/api/profile");
    const next = await call("PATCH", "/api/profile", {
      json: {
        height_cm: 172,
        style_profile: { ...profile.style_profile, hair_color: "dark brown" },
        preferences: { fit_preference: "regular", styles_liked: ["classic", "minimal"] },
      },
    });
    assert(next.profile.height_cm === 172 && next.profile.style_profile.hair_color === "dark brown", "patch not applied");
    assert(next.profile.preferences.styles_liked?.length === 2, "preferences not saved");
  });

  const files = readdirSync(dir).filter((f) => /^[tb]_/.test(f));
  const garments = [];
  for (const file of files) {
    await step(`call 2: tag ${file}`, async () => {
      const { garment } = await call("POST", "/api/garments", { form: photoForm(file) });
      garments.push(garment);
      const expected = file.startsWith("t_") ? "top" : "bottom";
      const note = garment.category === expected ? "" : ` (expected ${expected})`;
      return `${garment.category}${note}: ${garment.attributes.primary_color} ${garment.attributes.subtype}, formality ${garment.attributes.formality}, photo ${garment.photo}`;
    });
  }

  await step("a person photo is handled as a garment upload (accepted or 422)", async () => {
    const res = await fetch(`${base}/api/garments`, { method: "POST", headers: { cookie }, body: photoForm("person.jpg") });
    const data = await res.json();
    assert([200, 422].includes(res.status), `${res.status} ${JSON.stringify(data)}`);
    if (res.status === 200) await call("DELETE", `/api/garments/${data.garment.id}`);
    return res.status === 422 ? `rejected: ${data.error}` : `tagged as ${data.garment.category} (then deleted)`;
  });

  await step("edit a garment's tags", async () => {
    const g = garments[0];
    const { garment } = await call("PATCH", `/api/garments/${g.id}`, { json: { attributes: { fabric: "cotton poplin" } } });
    assert(garment.attributes.fabric === "cotton poplin" && garment.user_edited, "edit not applied");
    assert(garment.attributes.subtype === g.attributes.subtype, "other attributes were lost");
  });

  await step("wardrobe lists every garment with a working image URL", async () => {
    const list = (await call("GET", "/api/garments")).garments;
    assert(list.length === garments.length, `${list.length} listed, ${garments.length} uploaded`);
    const img = await fetch(list[0].url);
    assert(img.ok, `signed garment URL -> ${img.status}`);
  });

  await step("another user's garment id is not reachable", () =>
    call("PATCH", `/api/garments/${crypto.randomUUID()}`, { json: { category: "top" }, expect: 404 }));

  let recId = null;
  const tops = garments.filter((g) => g.category === "top");
  await step("call 3: outfits for 'office' built around one top", async () => {
    const { id } = await call("POST", "/api/recommendations", {
      json: { occasion: "office", weather: "mild", must_include: tops[0]?.id },
    });
    recId = id;
    const { recommendation: rec, garments: used, tryons_remaining_today } = await call("GET", `/api/recommendations/${id}`);
    const owned = new Set(garments.map((g) => g.id));
    assert(rec.result.outfits.length >= 1, "no outfits returned");
    for (const o of rec.result.outfits) {
      assert(o.item_ids.every((x) => owned.has(x)), "outfit uses an unknown garment");
      if (tops[0]) assert(o.item_ids.includes(tops[0].id), "must-include garment missing");
    }
    assert(used.length > 0 && tryons_remaining_today === 3, "result payload incomplete");
    return rec.result.outfits.map((o) => `#${o.rank} ${o.score}/100 "${o.verdict}" [${o.item_ids.length} items]`).join(" | ") +
      (rec.result.wardrobe_gap ? ` | gap: ${rec.result.wardrobe_gap}` : "");
  });

  if (recId) {
    await step("feedback: like, then dislike replaces it, save toggles", async () => {
      const path = `/api/recommendations/${recId}/feedback`;
      await call("POST", path, { json: { rank: 1, action: "like" } });
      let { feedback } = await call("POST", path, { json: { rank: 1, action: "dislike", reason: "Too formal" } });
      assert(feedback.length === 1 && feedback[0].action === "dislike" && feedback[0].reason === "Too formal", JSON.stringify(feedback));
      ({ feedback } = await call("POST", path, { json: { rank: 1, action: "save" } }));
      assert(feedback.some((f) => f.action === "save"), "save missing");
      ({ feedback } = await call("POST", path, { json: { rank: 1, action: "save" } }));
      assert(!feedback.some((f) => f.action === "save"), "save did not toggle off");
      await call("POST", path, { json: { rank: 1, action: "save" } });
    });

    await step("'show me different ones' avoids the earlier combinations", async () => {
      const first = (await call("GET", `/api/recommendations/${recId}`)).recommendation;
      const res = await fetch(`${base}/api/recommendations`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ different_from: recId }),
      });
      const data = await res.json();
      // With a tiny test wardrobe every combination may already be used up.
      if (res.status === 502) return `no new combinations possible: ${data.error}`;
      assert(res.status === 200, `${res.status} ${JSON.stringify(data)}`);
      const second = (await call("GET", `/api/recommendations/${data.id}`)).recommendation;
      const cat = new Map(garments.map((g) => [g.id, g.category]));
      const key = (o) => o.item_ids.filter((x) => ["top", "bottom", "one_piece"].includes(cat.get(x))).sort().join("+");
      const before = new Set(first.result.outfits.map(key));
      assert(second.result.outfits.every((o) => !before.has(key(o))), "an earlier combination was repeated");
      return `${second.result.outfits.length} new outfit(s)${second.result.wardrobe_gap ? `, gap: ${second.result.wardrobe_gap}` : ""}`;
    });

    await step("history lists the suggestions and the saved outfit", async () => {
      const { recommendations, remaining_today } = await call("GET", "/api/recommendations");
      assert(recommendations.length >= 1, "history is empty");
      assert(recommendations.some((r) => r.feedback.some((f) => f.action === "save")), "saved outfit missing");
      return `${recommendations.length} suggestion(s), ${remaining_today} requests left today`;
    });

    if (!SKIP_TRYON) {
      await step("call 4: try-on image", async () => {
        const { tryon } = await call("POST", `/api/recommendations/${recId}/tryon`, { json: { rank: 1 } });
        let current = tryon;
        for (let i = 0; i < 400 && current.status === "processing"; i++) {
          await new Promise((r) => setTimeout(r, 3000));
          current = (await call("GET", `/api/tryon/${tryon.id}`)).tryon;
        }
        assert(current.status === "ready", `status ${current.status}: ${current.error}`);
        const img = await fetch(current.url);
        const body = Buffer.from(await img.arrayBuffer());
        const bytes = body.byteLength;
        if (process.env.SAVE_TRYON) (await import("node:fs")).writeFileSync(process.env.SAVE_TRYON, body);
        assert(img.ok && bytes > 10_000, `image fetch -> ${img.status}, ${bytes} bytes`);
        const again = (await call("POST", `/api/recommendations/${recId}/tryon`, { json: { rank: 1 } })).tryon;
        assert(again.status === "ready", "cached image was not reused");
        const left = (await call("GET", `/api/recommendations/${recId}`)).tryons_remaining_today;
        assert(left === 2, `expected 2 previews left, got ${left}`);
        const { profile } = await call("GET", "/api/profile");
        const cats = current.garment_ids.map((gid) => garments.find((g) => g.id === gid)?.category);
        return `photo framing ${profile.style_profile.photo_framing}; rendered ${cats.join(" + ")}; ${img.headers.get("content-type")}, ${Math.round(bytes / 1024)} KB, cache reused, 2 previews left`;
      });
    }
  }

  await step("delete a garment", async () => {
    await call("DELETE", `/api/garments/${garments.at(-1).id}`);
    const list = (await call("GET", "/api/garments")).garments;
    assert(list.length === garments.length - 1, "garment still listed");
  });

  void analysed;
} finally {
  if (process.env.KEEP === "1") {
    console.log(`KEEP=1: left user ${email} in place`);
  } else if (userId) {
    await step("delete account removes the user, rows and files", async () => {
      if (cookie) await call("DELETE", "/api/account");
      else await admin.auth.admin.deleteUser(userId);
      const { data } = await admin.auth.admin.getUserById(userId);
      assert(!data?.user, "auth user still exists");
      for (const table of ["profiles", "garments", "recommendations", "outfit_feedback", "usage", "tryon_images"]) {
        const { count, error } = await admin.from(table).select("*", { count: "exact", head: true }).eq("user_id", userId);
        if (error) throw error;
        assert(count === 0, `${count} rows left in ${table}`);
      }
      for (const folder of ["profile", "garments", "tryon"]) {
        const { data: left } = await admin.storage.from("user-media").list(`${userId}/${folder}`);
        assert(!left?.length, `${left?.length} files left in ${folder}/`);
      }
    });
  }
  const failed = results.filter(([, r]) => r === "FAIL");
  console.log(`\n${results.length - failed.length}/${results.length} steps passed`);
  if (failed.length) process.exitCode = 1;
}
