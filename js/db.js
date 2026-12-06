import { CONFIG } from "./config.js";

const BASE = `${CONFIG.SUPABASE_URL}/rest/v1/`;

async function get(path) {
  const res = await fetch(BASE + path, { headers: { apikey: CONFIG.SUPABASE_KEY } });
  if (!res.ok) throw new Error(`Supabase returned ${res.status} for ${path.split("?")[0]}`);
  return res.json();
}

export function getLeads() {
  return get("leads?select=*");
}

export function getEvents() {
  return get("events?select=*&order=created_at.asc");
}
