import { getStore } from "@netlify/blobs";
import { admin } from "../lib/core.mjs";

export default async (req) =>
  admin(req, { store: getStore({ name: "prepadeal", consistency: "strong" }), env: process.env });

export const config = { path: "/api/admin" };
