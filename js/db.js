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
    const error = new Error(`Supabase returned ${res.status} for ${method} ${path.split("?")[0]}${detail ? `: ${detail}` : ""}`);
    error.status = res.status;
    throw error;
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

export function getIdentities() {
  return request("lead_identities?select=kind,value,lead_phone&order=kind.desc,created_at.asc");
}

// Every lead and event goes through this database function (supabase/part1.sql).
// Sending the same request_id again returns the first result and saves nothing new, so retries are safe.
// A refusal comes back as HTTP 200 with ok: false; it is thrown here with its code.
export function intakeTouch(payload) {
  return call("intake_touch", payload);
}

// Saves a queue result and its lead update together (supabase/queue.sql). It refuses the same way as intakeTouch.
export function saveQueueResult(payload) {
  return call("queue_result", payload);
}

// Saves a result or a correction, with follow-ups and Undo (supabase/queue2.sql).
export function saveQueueStep(payload) {
  return call("queue_step", payload);
}

// Newest first. Null until supabase/queue.sql has been run.
export async function getCallResults() {
  try {
    return await request("call_results?select=*&order=id.desc");
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

async function call(name, payload) {
  const result = await request(`rpc/${name}`, { method: "POST", body: { payload }, prefer: "return=representation" });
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
