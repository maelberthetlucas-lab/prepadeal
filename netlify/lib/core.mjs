// Logique d'accès au kit Prépa Deal.
// Chaque handler reçoit une Request standard et des dépendances { store, env },
// ce qui permet de le tester en local avec un store en mémoire.
import crypto from "node:crypto";
import JSZip from "jszip";
import KIT from "./kit-data.mjs";
import FILES from "./kit-files.mjs";

export const MAX_DEVICES = 2;
const COOKIE = "pd_acces";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const MAX_FAILS = 8;
const LOCK_MS = 15 * 60 * 1000;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

// ---------- Utilitaires ----------
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
const fail = (message, status) => json({ error: message }, status);

export const normEmail = (e) => String(e || "").trim().toLowerCase();
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
export const normCode = (c) => {
  const s = String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s.length === 8 ? s.slice(0, 4) + "-" + s.slice(4) : s;
};
const hmac = (secret, s) => crypto.createHmac("sha256", secret).update(s).digest("hex");
const buyerKey = (secret, email) => "acheteurs/" + hmac(secret, "email:" + email).slice(0, 40);
const deviceKey = (secret, token) => "appareils/" + hmac(secret, "appareil:" + token).slice(0, 40);
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
export function genCode() {
  const bytes = crypto.randomBytes(8);
  let s = "";
  for (let i = 0; i < 8; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s.slice(0, 4) + "-" + s.slice(4);
}
const codeHash = (secret, code) => hmac(secret, "code:" + normCode(code));

function readCookie(req, name) {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}
const setCookie = (value, maxAge) =>
  `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

async function body(req) {
  try { return await req.json(); } catch { return {}; }
}
function getSecret(env) {
  const s = env.SESSION_SECRET;
  return s && s.length >= 16 ? s : null;
}
// Adresse de contact affichée dans les messages d'erreur : variable d'environnement CONTACT_EMAIL.
const contact = (env) => (env.CONTACT_EMAIL ? `écris à ${env.CONTACT_EMAIL}` : "contacte-nous via le site");

// Retrouve l'acheteur connecté à partir du cookie de l'appareil.
async function currentBuyer(req, { store, env }) {
  const secret = getSecret(env);
  if (!secret) return null;
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const dKey = deviceKey(secret, token);
  const device = await store.get(dKey, { type: "json" });
  if (!device) return null;
  const buyer = await store.get(device.buyer, { type: "json" });
  if (!buyer || buyer.revoked) return null;
  if (!buyer.devices.some((d) => d.key === dKey)) return null; // appareil réinitialisé
  return { buyer, bKey: device.buyer };
}

// ---------- Connexion acheteur ----------
export async function login(req, deps) {
  const { store, env } = deps;
  if (req.method !== "POST") return fail("Méthode non autorisée.", 405);
  const secret = getSecret(env);
  if (!secret) return fail("Le site n'est pas encore configuré.", 500);
  const { email: rawEmail, code } = await body(req);
  const email = normEmail(rawEmail);
  const wrong = "E-mail ou code d'accès incorrect.";
  if (!isEmail(email) || !code) return fail(wrong, 401);

  const bKey = buyerKey(secret, email);
  const buyer = await store.get(bKey, { type: "json" });
  if (!buyer) return fail(wrong, 401);

  const now = Date.now();
  if (buyer.lockedUntil && buyer.lockedUntil > now)
    return fail("Trop d'essais. Réessaie dans 15 minutes.", 429);

  if (!safeEqual(codeHash(secret, code), buyer.codeHash)) {
    buyer.fails = (buyer.fails || 0) + 1;
    if (buyer.fails >= MAX_FAILS) { buyer.lockedUntil = now + LOCK_MS; buyer.fails = 0; }
    await store.setJSON(bKey, buyer);
    return fail(wrong, 401);
  }
  if (buyer.revoked) return fail(`Cet accès a été désactivé : ${contact(env)}.`, 403);
  buyer.fails = 0;
  buyer.lockedUntil = 0;

  // Déjà connecté sur cet appareil : on réutilise l'emplacement.
  const existing = readCookie(req, COOKIE);
  if (existing) {
    const dKey = deviceKey(secret, existing);
    if (buyer.devices.some((d) => d.key === dKey)) {
      await store.setJSON(bKey, buyer);
      return json({ ok: true, email: buyer.email });
    }
  }
  if (buyer.devices.length >= MAX_DEVICES) {
    await store.setJSON(bKey, buyer);
    return fail(
      `Ton accès est déjà utilisé sur ${MAX_DEVICES} appareils, le maximum. Si tu as changé d'appareil, ${contact(env)} pour le réinitialiser.`,
      403
    );
  }
  const token = crypto.randomBytes(32).toString("base64url");
  const dKey = deviceKey(secret, token);
  const ua = (req.headers.get("user-agent") || "").slice(0, 160);
  buyer.devices.push({ key: dKey, created: new Date().toISOString(), ua });
  await store.setJSON(dKey, { buyer: bKey, created: new Date().toISOString() });
  await store.setJSON(bKey, buyer);
  return json({ ok: true, email: buyer.email }, 200, { "set-cookie": setCookie(token, COOKIE_MAX_AGE) });
}

export async function me(req, deps) {
  const cur = await currentBuyer(req, deps);
  if (!cur) return fail("Non connecté.", 401);
  return json({ email: cur.buyer.email, name: cur.buyer.name || "" });
}

export async function logout() {
  // Se déconnecter ne libère pas l'emplacement : seul l'administrateur peut réinitialiser les appareils.
  return json({ ok: true }, 200, { "set-cookie": setCookie("", 0) });
}

// ---------- Contenu protégé ----------
export async function kit(req, deps) {
  const cur = await currentBuyer(req, deps);
  if (!cur) return fail("Non connecté.", 401);
  return json({ email: cur.buyer.email, ...KIT });
}

const xmlEscape = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export async function watermarkXlsx(b64, label) {
  const zip = await JSZip.loadAsync(Buffer.from(b64, "base64"));
  const safe = xmlEscape(label);
  for (const name of Object.keys(zip.files)) {
    if (/^xl\/(worksheets\/[^/]+\.xml|sharedStrings\.xml)$/.test(name) || name === "docProps/core.xml") {
      const xml = await zip.file(name).async("string");
      if (xml.includes("{{LICENCE}}")) zip.file(name, xml.split("{{LICENCE}}").join(safe));
    }
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export async function download(req, deps) {
  const cur = await currentBuyer(req, deps);
  if (!cur) return fail("Non connecté.", 401);
  const f = new URL(req.url).searchParams.get("f");
  const file = FILES[f];
  if (!file) return fail("Fichier introuvable.", 404);
  const label = cur.buyer.name ? `${cur.buyer.name} (${cur.buyer.email})` : cur.buyer.email;
  const buf = await watermarkXlsx(file.b64, label);
  return new Response(buf, {
    status: 200,
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${file.name}"`,
      "cache-control": "no-store",
    },
  });
}

// ---------- Administration ----------
export async function admin(req, deps) {
  const { store, env } = deps;
  if (req.method !== "POST") return fail("Méthode non autorisée.", 405);
  const secret = getSecret(env);
  if (!secret || !env.ADMIN_KEY || env.ADMIN_KEY.length < 12)
    return fail("Le site n'est pas encore configuré (SESSION_SECRET et ADMIN_KEY).", 500);
  const b = await body(req);
  if (!b.key || !safeEqual(b.key, env.ADMIN_KEY)) {
    await new Promise((r) => setTimeout(r, 800));
    return fail("Mot de passe administrateur incorrect.", 401);
  }

  if (b.action === "list") {
    const { blobs } = await store.list({ prefix: "acheteurs/" });
    const rows = [];
    for (const { key } of blobs) {
      const x = await store.get(key, { type: "json" });
      if (x) rows.push({ email: x.email, name: x.name || "", createdAt: x.createdAt, devices: x.devices.length, revoked: !!x.revoked });
    }
    rows.sort((a, c) => (a.createdAt < c.createdAt ? 1 : -1));
    return json({ buyers: rows, maxDevices: MAX_DEVICES });
  }

  const email = normEmail(b.email);
  if (!isEmail(email)) return fail("Adresse e-mail invalide.", 400);
  const bKey = buyerKey(secret, email);
  const buyer = await store.get(bKey, { type: "json" });

  if (b.action === "create") {
    if (buyer) return fail("Cet acheteur existe déjà. Utilise « Nouveau code » si besoin.", 409);
    const code = genCode();
    const name = String(b.name || "").trim().slice(0, 80);
    await store.setJSON(bKey, {
      email, name, codeHash: codeHash(secret, code), devices: [], revoked: false,
      createdAt: new Date().toISOString(), fails: 0, lockedUntil: 0,
    });
    return json({ ok: true, email, name, code });
  }

  if (!buyer) return fail("Aucun acheteur avec cet e-mail.", 404);

  if (b.action === "newcode") {
    const code = genCode();
    buyer.codeHash = codeHash(secret, code);
    buyer.fails = 0; buyer.lockedUntil = 0;
    await store.setJSON(bKey, buyer);
    return json({ ok: true, email, code });
  }
  if (b.action === "reset") {
    for (const d of buyer.devices) await store.delete(d.key);
    buyer.devices = [];
    buyer.fails = 0; buyer.lockedUntil = 0;
    await store.setJSON(bKey, buyer);
    return json({ ok: true });
  }
  if (b.action === "revoke" || b.action === "restore") {
    buyer.revoked = b.action === "revoke";
    await store.setJSON(bKey, buyer);
    return json({ ok: true });
  }
  return fail("Action inconnue.", 400);
}
