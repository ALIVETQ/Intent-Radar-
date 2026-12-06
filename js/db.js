import { CONFIG } from "./config.js";

const BASE = `${CONFIG.SUPABASE_URL}/rest/v1/`;

async function request(path, { method = "GET", body } = {}) {
  const headers = { apikey: CONFIG.SUPABASE_KEY };
  if (body) {
    headers["Content-Type"] = "application/json";
    headers.Prefer = "return=minimal";
  }
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(`Supabase returned ${res.status} for ${method} ${path.split("?")[0]}`);
  return method === "GET" ? res.json() : null;
}

export function getLeads() {
  return request("leads?select=*");
}

export function getEvents() {
  return request("events?select=*&order=created_at.asc");
}

export function setStage(phone, stage) {
  return request(`leads?phone=eq.${encodeURIComponent(phone)}`, { method: "PATCH", body: { crm_stage: stage } });
}

export function addEvent(event) {
  return request("events", { method: "POST", body: event });
}
