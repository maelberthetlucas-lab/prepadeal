import { getStore } from "@netlify/blobs";
import { download } from "../lib/core.mjs";

export default async (req) =>
  download(req, { store: getStore({ name: "prepadeal", consistency: "strong" }), env: process.env });

export const config = { path: "/api/download" };
