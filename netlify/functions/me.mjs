import { getStore } from "@netlify/blobs";
import { me } from "../lib/core.mjs";

export default async (req) =>
  me(req, { store: getStore({ name: "prepadeal", consistency: "strong" }), env: process.env });

export const config = { path: "/api/me" };
