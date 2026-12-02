// Checks that one user cannot read or change another user's data, through the
// app's API or by calling Supabase directly with the public key.
//
//   node --env-file=.env.local scripts/security-check.mjs <any-image.jpg> [base-url]
import { readFileSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

const [imagePath, base = "http://localhost:3000"] = process.argv.slice(2);
if (!imagePath) throw new Error("usage: security-check.mjs <image> [base-url]");
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUB = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(URL_, process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const TABLES = ["profiles", "garments", "recommendations", "outfit_feedback", "usage", "tryon_images"];

let failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };

async function makeUser(tag) {
  const email = `curveaura-e2e-${tag}-${Date.now()}@example.com`, password = `Sec-${crypto.randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const jar = new Map();
  const ssr = createServerClient(URL_, PUB, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) } });
  await ssr.auth.signInWithPassword({ email, password });
  await new Promise((r) => setTimeout(r, 200));
  const direct = createClient(URL_, PUB, { auth: { persistSession: false } });
  await direct.auth.signInWithPassword({ email, password });
  return { id: data.user.id, cookie: [...jar].map(([n, v]) => `${n}=${v}`).join("; "), direct };
}
const call = (user, method, path, json) => fetch(base + path, { method, headers: { cookie: user.cookie, ...(json ? { "content-type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined });

const a = await makeUser("a"), b = await makeUser("b");
try {
  // User A's data, written directly so no AI call is needed.
  const garmentId = crypto.randomUUID(), path = `${a.id}/garments/${garmentId}.jpg`;
  await admin.storage.from("user-media").upload(path, readFileSync(imagePath), { contentType: "image/jpeg" });
  const attributes = { subtype: "shirt", primary_color: "blue", secondary_colors: [], pattern: "solid", fabric: "cotton", fit: "regular", formality: 3, seasons: [], style_tags: [], description: "A blue shirt." };
  let r = await admin.from("profiles").insert({ user_id: a.id, consent_at: new Date().toISOString(), height_cm: 170 }); if (r.error) throw r.error;
  r = await admin.from("garments").insert({ id: garmentId, user_id: a.id, image_path: path, category: "top", attributes, status: "ready" }); if (r.error) throw r.error;
  const rec = await admin.from("recommendations").insert({ user_id: a.id, occasion: "casual", result: { outfits: [{ rank: 1, item_ids: [garmentId], score: 80, verdict: "v", reasons: ["r"], tip: "t" }], wardrobe_gap: null }, model: "manual" }).select("id").single(); if (rec.error) throw rec.error;
  const tryon = await admin.from("tryon_images").insert({ user_id: a.id, recommendation_id: rec.data.id, rank: 1, garment_ids: [garmentId], image_path: path, status: "ready" }).select("id").single(); if (tryon.error) throw tryon.error;

  console.log("-- through the app's API, as user B");
  for (const [method, p, body] of [
    ["PATCH", `/api/garments/${garmentId}`, { category: "bottom" }],
    ["DELETE", `/api/garments/${garmentId}`],
    ["GET", `/api/recommendations/${rec.data.id}`],
    ["POST", `/api/recommendations/${rec.data.id}/feedback`, { rank: 1, action: "like" }],
    ["POST", `/api/recommendations/${rec.data.id}/tryon`, { rank: 1 }],
    ["GET", `/api/tryon/${tryon.data.id}`],
    ["POST", "/api/recommendations", { different_from: rec.data.id }],
  ]) { const res = await call(b, method, p, body); check(`${method} ${p.replace(/[0-9a-f-]{36}/g, ":id")}`, res.status === 404, `HTTP ${res.status}`); }
  let res = await call(b, "POST", "/api/outfits", { item_ids: [garmentId] });
  check("POST /api/outfits with A's garment", res.status === 400, `HTTP ${res.status}`);
  res = await call(b, "GET", "/api/garments"); check("B's wardrobe does not list A's garment", !(await res.text()).includes(garmentId));
  res = await fetch(`${base}/api/garments`); check("API without a session", res.status === 401, `HTTP ${res.status}`);
  res = await fetch(`${base}/api/account`, { method: "DELETE" }); check("account deletion without a session", res.status === 401, `HTTP ${res.status}`);

  console.log("-- straight to Supabase with the public key");
  const anon = createClient(URL_, PUB, { auth: { persistSession: false } });
  for (const t of TABLES) {
    const an = await anon.from(t).select("*").limit(5);
    check(`anonymous read of ${t}`, Boolean(an.error) || an.data.length === 0, an.error ? "denied" : "0 rows");
    const other = await b.direct.from(t).select("*").eq("user_id", a.id).limit(5);
    check(`user B reads A's ${t}`, Boolean(other.error) || other.data.length === 0, other.error ? "denied" : "0 rows");
  }
  const own = await a.direct.from("garments").select("id");
  check("user A can read their own garments (RLS works both ways)", !own.error && own.data.length === 1);
  let w = await b.direct.from("garments").update({ category: "bottom" }).eq("id", garmentId).select("id");
  check("user B updates A's garment", Boolean(w.error) || w.data.length === 0, w.error ? "denied" : "0 rows changed");
  w = await a.direct.from("usage").upsert({ user_id: a.id, date: new Date().toISOString().slice(0, 10), outfit_requests: 0 }).select();
  check("user A resets their own usage counter", Boolean(w.error), w.error ? "denied" : "ALLOWED");
  w = await a.direct.from("garments").insert({ user_id: a.id, image_path: "x", category: "top", attributes, status: "ready" }).select("id");
  check("user A inserts a garment directly, bypassing the app", Boolean(w.error), w.error ? "denied" : "ALLOWED");
  w = await b.direct.rpc("increment_usage", { p_user: a.id, p_kind: "outfit" });
  check("user B calls the usage function", Boolean(w.error), w.error ? "denied" : "ALLOWED");
  for (const [who, client] of [["anonymous", anon], ["user B", b.direct], ["user A (direct, not via app)", a.direct]]) {
    const d = await client.storage.from("user-media").download(path);
    check(`${who} downloads A's photo from storage`, Boolean(d.error), d.error ? "denied" : "ALLOWED");
    const s = await client.storage.from("user-media").createSignedUrl(path, 60);
    check(`${who} creates a signed URL for A's photo`, Boolean(s.error) || !s.data?.signedUrl, s.error ? "denied" : "ALLOWED");
  }
  const pub = await fetch(`${URL_}/storage/v1/object/public/user-media/${path}`);
  check("public URL of A's photo", pub.status !== 200, `HTTP ${pub.status}`);
  const still = await admin.from("garments").select("category").eq("id", garmentId).single();
  check("A's garment is unchanged after all of the above", still.data?.category === "top");
} finally {
  for (const u of [a, b]) {
    for (const f of ["profile", "garments", "tryon"]) { const { data } = await admin.storage.from("user-media").list(`${u.id}/${f}`); if (data?.length) await admin.storage.from("user-media").remove(data.map((x) => `${u.id}/${f}/${x.name}`)); }
    await admin.auth.admin.deleteUser(u.id);
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed; test users removed");
  if (failed) process.exitCode = 1;
}
