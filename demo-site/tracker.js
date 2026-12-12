// Sends StayNear activity to Intent Radar as web events, and links the visitor to a lead.
// Supabase access goes through ../js/db.js, which reads the URL and publishable key from ../js/config.js.

import { getLeads, upsertLead, addEvent } from "../js/db.js";
import { nextOwner, sendMessage } from "../js/signal.js";
import { propertyById, UNIVERSITIES } from "./data.js";

const TYPES = new Set(["listing_view", "room_saved", "price_view", "enquiry_started"]);
// Each of these is sent at most once per property in this browser session.
const ONCE_PER_SESSION = new Set(["listing_view", "price_view", "enquiry_started", "room_saved"]);
const VISITOR_KEY = "staynear.visitor";
const SENT_KEY = "staynear.sent";
const DUPLICATE_MS = 500;
const RETRY_MS = 2000;

const lastCall = new Map();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// ui.js turns these into toasts, so this module needs no UI imports.
function note(message) {
  window.dispatchEvent(new CustomEvent("staynear:note", { detail: message }));
}

function readJson(storage, key, fallback) {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)); } catch { /* private mode: keep going */ }
}

export const currentVisitor = () => readJson(localStorage, VISITOR_KEY, null);

function changed() {
  window.dispatchEvent(new CustomEvent("staynear:visitor"));
}

// Creates the lead on first sign-in, with the same owner rule as the board. An existing phone is left alone.
async function ensureLead(visitor) {
  if (!visitor) return false;
  if (visitor.synced) return true;
  try {
    const leads = await getLeads();
    if (!leads.some(l => l.phone === visitor.phone)) {
      await upsertLead({ phone: visitor.phone, name: visitor.name, crm_stage: "new", owner: nextOwner(leads) });
    }
    const latest = currentVisitor();
    if (latest && latest.phone === visitor.phone) writeJson(localStorage, VISITOR_KEY, { ...latest, synced: true });
    return true;
  } catch {
    note("Could not reach Intent Radar. Your visit is not being tracked right now.");
    return false;
  }
}

export function signIn({ name, phone }) {
  writeJson(localStorage, VISITOR_KEY, { name, phone, synced: false });
  changed();
  return ensureLead(currentVisitor());
}

export function signOut() {
  try { localStorage.removeItem(VISITOR_KEY); } catch { /* ignore */ }
  changed();
}

// Clears everything this demo stores, so the demo can be run again from scratch.
export function resetVisitor() {
  try {
    Object.keys(localStorage).filter(k => k.startsWith("staynear.")).forEach(k => localStorage.removeItem(k));
    sessionStorage.removeItem(SENT_KEY);
  } catch { /* ignore */ }
  lastCall.clear();
  changed();
}

async function insert(row) {
  try {
    await addEvent(row);
  } catch {
    await wait(RETRY_MS);
    try {
      await addEvent(row);
    } catch {
      note("Could not save that activity. Browsing still works.");
      return false;
    }
  }
  return true;
}

export async function track(type, detail = {}) {
  if (!TYPES.has(type)) return;
  const visitor = currentVisitor();
  if (!visitor) return;
  const id = detail.property_id || "";
  const key = `${type}|${id}`;

  const now = Date.now();
  if (now - (lastCall.get(key) || 0) < DUPLICATE_MS) return;
  lastCall.set(key, now);

  const sent = new Set(readJson(sessionStorage, SENT_KEY, []));
  if (ONCE_PER_SESSION.has(type) && sent.has(key)) return;
  sent.add(key);
  writeJson(sessionStorage, SENT_KEY, [...sent]);

  const forget = () => {
    const again = new Set(readJson(sessionStorage, SENT_KEY, []));
    again.delete(key);
    writeJson(sessionStorage, SENT_KEY, [...again]);
  };

  if (!(await ensureLead(visitor))) { forget(); return; }
  const property = propertyById(id);
  const ok = await insert({
    lead_phone: visitor.phone,
    source: "web",
    type,
    text: `Tracked from demo site: ${property ? property.name : "StayNear"}`,
    fields: {},
  });
  if (!ok) forget();
}

// An enquiry is read like a WhatsApp message through the same path as the board's signal console.
export async function sendEnquiry({ name, phone, text }) {
  const visitor = currentVisitor() || { name, phone };
  const linked = await ensureLead(visitor);
  let owner = null;
  if (!linked) {
    try { owner = nextOwner(await getLeads()); } catch { owner = null; }
  }
  return sendMessage({
    phone: visitor.phone,
    name: visitor.name,
    source: "whatsapp",
    text,
    isNew: !linked,
    owner,
    universities: Object.values(UNIVERSITIES).flat(),
  });
}

window.StayNear = {
  track,
  get visitor() { return currentVisitor(); },
};
