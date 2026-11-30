import { getStore } from "@netlify/blobs";
import { logout } from "../lib/core.mjs";

export default async (req) =>
  logout(req, { store: getStore({ name: "prepadeal", consistency: "strong" }), env: process.env });

export const config = { path: "/api/logout" };
