import { CONFIG } from "./config.js";

const BASE = `${CONFIG.SUPABASE_URL}/rest/v1/`;

async function request(path, { method = "GET", body, prefer } = {}) {
  const headers = { apikey: CONFIG.SUPABASE_KEY };
  if (body) {
    headers["Content-Type"] = "application/json";
    headers.Prefer = prefer || "return=minimal";
  }
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json()).message || ""; } catch { detail = ""; }
    throw new Error(`Supabase returned ${res.status} for ${method} ${path.split("?")[0]}${detail ? `: ${detail}` : ""}`);
  }
  if (method === "GET" || (prefer || "").includes("return=representation")) return res.json();
  return null;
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

export function upsertLead(lead) {
  return request("leads?on_conflict=phone", {
    method: "POST",
    body: lead,
    prefer: "resolution=ignore-duplicates,return=minimal",
  });
}

export async function addEvent(event) {
  const rows = await request("events", { method: "POST", body: event, prefer: "return=representation" });
  return Array.isArray(rows) ? rows[0] : rows;
}
