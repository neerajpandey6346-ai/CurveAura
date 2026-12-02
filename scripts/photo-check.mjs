// Checks the garment photo clean-up against a running dev server and real storage.
//
//   node --env-file=.env.local scripts/photo-check.mjs <out-dir> <base-url> <photo.jpg>...
import { readFileSync, writeFileSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

const [out, base, ...photos] = process.argv.slice(2);
if (!photos.length) throw new Error("usage: photo-check.mjs <out-dir> <base-url> <photo.jpg>...");
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, PUB = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const admin = createClient(URL_, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const email = `curveaura-e2e-${Date.now()}@example.com`, password = `P-${crypto.randomUUID()}`;
const { data: u } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
const uid = u.user.id;
const jar = new Map();
const ssr = createServerClient(URL_, PUB, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) } });
await ssr.auth.signInWithPassword({ email, password });
await new Promise((r) => setTimeout(r, 200));
const cookie = [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
const call = async (method, path, json) => {
  const t = Date.now();
  const r = await fetch(base + path, { method, headers: { cookie, ...(json ? { "content-type": "application/json" } : {}) }, body: json ? JSON.stringify(json) : undefined });
  return { status: r.status, body: await r.json().catch(() => null), secs: ((Date.now() - t) / 1000).toFixed(1) };
};
const attributes = { subtype: "item", primary_color: "blue", secondary_colors: [], pattern: "solid", fabric: "cotton", fit: "regular", formality: 2, seasons: [], style_tags: [], description: "Test item." };
const stored = async () => (await admin.storage.from("user-media").list(`${uid}/garments`)).data ?? [];
try {
  await admin.from("profiles").insert({ user_id: uid, consent_at: new Date().toISOString() });
  const ids = [];
  for (const file of photos) {
    const id = crypto.randomUUID();
    ids.push(id);
    const path = `${uid}/garments/${id}.jpg`;
    await admin.storage.from("user-media").upload(path, readFileSync(file), { contentType: "image/jpeg" });
    await admin.from("garments").insert({ id, user_id: uid, image_path: path, category: "top", attributes, status: "ready" });
  }
  for (const [i, id] of ids.entries()) {
    const r = await call("POST", `/api/garments/${id}/photo`, { mode: "clean" });
    console.log(`${photos[i].split("/").pop()} -> clean: HTTP ${r.status} in ${r.secs}s: ${r.body?.garment?.photo ?? r.body?.error}`);
    if (r.body?.garment?.url) writeFileSync(`${out}/clean-${i}.jpg`, Buffer.from(await (await fetch(r.body.garment.url)).arrayBuffer()));
  }
  let r = await call("POST", `/api/garments/${ids[0]}/photo`, { mode: "original" });
  console.log(`back to original: HTTP ${r.status} in ${r.secs}s: ${r.body?.garment?.photo}`);
  r = await call("POST", `/api/garments/${ids[0]}/photo`, { mode: "clean" });
  console.log(`clean again (reuses the stored copy): HTTP ${r.status} in ${r.secs}s: ${r.body?.garment?.photo}`);
  console.log("files stored:", (await stored()).map((f) => f.name.replace(/^[0-9a-f-]{36}/, "<id>")).sort().join(", "));
  r = await call("DELETE", `/api/garments/${ids[0]}`);
  console.log(`delete first garment: HTTP ${r.status}; its files left: ${(await stored()).filter((f) => f.name.startsWith(ids[0])).length}`);
  r = await call("POST", `/api/garments/${crypto.randomUUID()}/photo`, { mode: "clean" });
  console.log(`unknown garment: HTTP ${r.status}`);
} finally {
  const left = await stored();
  if (left.length) await admin.storage.from("user-media").remove(left.map((x) => `${uid}/garments/${x.name}`));
  await admin.auth.admin.deleteUser(uid);
  console.log("test user removed");
}
