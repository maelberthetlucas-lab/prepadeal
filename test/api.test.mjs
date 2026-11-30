// Tests de l'API d'accès : node test/api.test.mjs
import assert from "node:assert/strict";
import JSZip from "jszip";
import * as core from "../netlify/lib/core.mjs";
import { memoryStore } from "./memory-store.mjs";

const env = { SESSION_SECRET: "secret-de-test-0123456789", ADMIN_KEY: "admin-de-test-123" };
const store = memoryStore();
const deps = { store, env };
const base = "https://prepadeal.test";
const post = (path, body, cookie) =>
  new Request(base + path, { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const get = (path, cookie) => new Request(base + path, { headers: cookie ? { cookie } : {} });
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];
let passed = 0;
const t = async (name, fn) => { await fn(); passed++; console.log("ok -", name); };

const BUYER = "acheteur.test@exemple.fr";

await t("admin refuse un mauvais mot de passe", async () => {
  const r = await core.admin(post("/api/admin", { key: "faux", action: "list" }), deps);
  assert.equal(r.status, 401);
});

let code;
await t("admin crée un accès et renvoie un code", async () => {
  const r = await core.admin(post("/api/admin", { key: env.ADMIN_KEY, action: "create", email: " Acheteur.Test@Exemple.fr ", name: "Alex Martin" }), deps);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.match(d.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(d.email, BUYER);
  code = d.code;
});

await t("créer deux fois le même acheteur est refusé", async () => {
  const r = await core.admin(post("/api/admin", { key: env.ADMIN_KEY, action: "create", email: BUYER, name: "X" }), deps);
  assert.equal(r.status, 409);
});

await t("le contenu est refusé sans connexion", async () => {
  assert.equal((await core.kit(get("/api/kit"), deps)).status, 401);
  assert.equal((await core.download(get("/api/download?f=1"), deps)).status, 401);
});

await t("mauvais code refusé", async () => {
  const r = await core.login(post("/api/login", { email: BUYER, code: "AAAA-AAAA" }), deps);
  assert.equal(r.status, 401);
});

let c1, c2;
await t("connexion appareil 1 (code en minuscules et sans tiret accepté)", async () => {
  const r = await core.login(post("/api/login", { email: BUYER.toUpperCase(), code: code.toLowerCase().replace("-", "") }), deps);
  assert.equal(r.status, 200);
  c1 = cookieOf(r);
  assert.match(c1, /^pd_acces=/);
});

await t("appareil 1 lit le kit, avec son e-mail", async () => {
  const r = await core.kit(get("/api/kit", c1), deps);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.email, BUYER);
  assert.equal(d.questions.length, 150);
  assert.equal(d.glossary.length, 79);
});

await t("se reconnecter sur le même appareil ne consomme pas d'emplacement", async () => {
  const r = await core.login(post("/api/login", { email: BUYER, code }, c1), deps);
  assert.equal(r.status, 200);
  const list = await (await core.admin(post("/api/admin", { key: env.ADMIN_KEY, action: "list" }), deps)).json();
  assert.equal(list.buyers[0].devices, 1);
});

await t("connexion appareil 2", async () => {
  const r = await core.login(post("/api/login", { email: BUYER, code }), deps);
  assert.equal(r.status, 200);
  c2 = cookieOf(r);
});

await t("un 3e appareil est refusé", async () => {
  const r = await core.login(post("/api/login", { email: BUYER, code }), deps);
  assert.equal(r.status, 403);
  assert.match((await r.json()).error, /2 appareils/);
});

await t("le fichier Excel téléchargé porte le nom de l'acheteur", async () => {
  const r = await core.download(get("/api/download?f=3", c2), deps);
  assert.equal(r.status, 200);
  const zip = await JSZip.loadAsync(Buffer.from(await r.arrayBuffer()));
  let found = 0, left = 0;
  for (const name of Object.keys(zip.files)) {
    if (zip.files[name].dir) continue;
    const s = await zip.file(name).async("string");
    if (s.includes("Alex Martin (" + BUYER + ")")) found++;
    if (s.includes("{{LICENCE}}")) left++;
  }
  assert.ok(found >= 3, "filigrane présent dans les feuilles");
  assert.equal(left, 0, "plus aucun marqueur");
  assert.equal((await core.download(get("/api/download?f=9", c2), deps)).status, 404);
});

await t("réinitialiser les appareils coupe les anciennes sessions et libère les emplacements", async () => {
  const r = await core.admin(post("/api/admin", { key: env.ADMIN_KEY, action: "reset", email: BUYER }), deps);
  assert.equal(r.status, 200);
  assert.equal((await core.kit(get("/api/kit", c1), deps)).status, 401);
  const r2 = await core.login(post("/api/login", { email: BUYER, code }), deps);
  assert.equal(r2.status, 200);
  c1 = cookieOf(r2);
});

await t("désactiver bloque l'accès, réactiver le rend", async () => {
  await core.admin(post("/api/admin", { key: env.ADMIN_KEY, action: "revoke", email: BUYER }), deps);
  assert.equal((await core.kit(get("/api/kit", c1), deps)).status, 401);
  assert.equal((await core.login(post("/api/login", { email: BUYER, code }), deps)).status, 403);
  await core.admin(post("/api/admin", { key: env.ADMIN_KEY, action: "restore", email: BUYER }), deps);
  assert.equal((await core.kit(get("/api/kit", c1), deps)).status, 200);
});

await t("nouveau code : l'ancien ne marche plus, le nouveau oui", async () => {
  const d = await (await core.admin(post("/api/admin", { key: env.ADMIN_KEY, action: "newcode", email: BUYER }), deps)).json();
  assert.equal((await core.login(post("/api/login", { email: BUYER, code }), deps)).status, 401);
  assert.equal((await core.login(post("/api/login", { email: BUYER, code: d.code }, c1), deps)).status, 200);
  code = d.code;
});

await t("trop d'essais ratés bloquent temporairement, même avec le bon code", async () => {
  for (let i = 0; i < 8; i++) await core.login(post("/api/login", { email: BUYER, code: "ZZZZ-ZZZZ" }), deps);
  assert.equal((await core.login(post("/api/login", { email: BUYER, code }), deps)).status, 429);
});

await t("rien n'est stocké en clair : ni e-mail dans les clés, ni code", async () => {
  for (const [k, v] of store._map) {
    assert.ok(!k.includes("@"), "clé sans e-mail");
    assert.ok(!v.includes(code), "code jamais stocké");
  }
});

await t("site non configuré : erreur claire", async () => {
  const r = await core.login(post("/api/login", { email: BUYER, code }), { store, env: {} });
  assert.equal(r.status, 500);
});

console.log(`\n${passed} tests réussis`);
