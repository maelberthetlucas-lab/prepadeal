// Serveur local de test : sert public/ et branche /api/* sur core.mjs avec un store en mémoire.
// Usage : SESSION_SECRET=... ADMIN_KEY=... node test/server.mjs [port]
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import * as core from "../netlify/lib/core.mjs";
import { memoryStore } from "./memory-store.mjs";

const root = path.resolve(new URL("../public", import.meta.url).pathname);
const port = Number(process.argv[2] || 8888);
const deps = { store: memoryStore(), env: process.env };
const routes = { "/api/login": core.login, "/api/me": core.me, "/api/logout": core.logout, "/api/kit": core.kit, "/api/download": core.download, "/api/admin": core.admin };
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const handler = routes[url.pathname];
  if (handler) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const request = new Request(url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
    const r = await handler(request, deps);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  let p = path.join(root, decodeURIComponent(url.pathname));
  if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
  try {
    if ((await fs.stat(p)).isDirectory()) p = path.join(p, "index.html");
    const data = await fs.readFile(p);
    res.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404); res.end("Not found");
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
