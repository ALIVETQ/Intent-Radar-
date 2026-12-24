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

// One lead and its events, for the StayNear presenter view.
export async function getLeadWithEvents(phone) {
  const key = encodeURIComponent(phone);
  const [leads, events] = await Promise.all([
    request(`leads?select=*&phone=eq.${key}`),
    request(`events?select=*&lead_phone=eq.${key}&order=created_at.asc`),
  ]);
  return { lead: leads[0] || null, events };
}

export function getPartners() {
  return request("partners?select=id,name,type&order=name.asc");
}

export async function getPartner(id) {
  const rows = await request(`partners?select=id,name,type&id=eq.${encodeURIComponent(id)}`);
  return rows[0] || null;
}

export function getIdentities() {
  return request("lead_identities?select=kind,value,lead_phone&order=kind.desc,created_at.asc");
}

// The only write path: every lead and event goes through this database function (supabase/part1.sql).
// Sending the same request_id again returns the first result and saves nothing new, so retries are safe.
// A refusal comes back as HTTP 200 with ok: false; it is thrown here with its code.
export async function intakeTouch(payload) {
  const result = await request("rpc/intake_touch", { method: "POST", body: { payload }, prefer: "return=representation" });
  if (!result || result.ok !== true) {
    const error = new Error((result && result.error) || "The database did not accept this.");
    error.code = result && result.code;
    throw error;
  }
  return result;
}

// Events from this browser ID that are not linked to a lead yet, for the StayNear presenter view.
export function getAnonymousEvents(visitorId) {
  return request(`events?select=id,type,created_at&visitor_id=eq.${encodeURIComponent(visitorId)}&lead_phone=is.null&order=created_at.asc`);
}
