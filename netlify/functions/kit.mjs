import { getStore } from "@netlify/blobs";
import { kit } from "../lib/core.mjs";

export default async (req) =>
  kit(req, { store: getStore({ name: "prepadeal", consistency: "strong" }), env: process.env });

export const config = { path: "/api/kit" };
