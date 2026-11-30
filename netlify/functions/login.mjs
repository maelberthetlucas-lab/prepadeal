import { getStore } from "@netlify/blobs";
import { login } from "../lib/core.mjs";

export default async (req) =>
  login(req, { store: getStore({ name: "prepadeal", consistency: "strong" }), env: process.env });

export const config = { path: "/api/login" };
