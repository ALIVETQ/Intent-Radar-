// Sends StayNear activity to Intent Radar as web events, and links the visitor to a lead.
// Supabase access goes through ../js/db.js, which reads the URL and publishable key from ../js/config.js.
//
// Before sign-in, events carry only an anonymous browser ID (visitor_id) and no phone.
// Once the visitor has a lead (sign-in or an enquiry), one PATCH gives those events the lead's phone,
// and later events carry both. Nothing is tracked until the visitor accepts, and nothing after a decline.

import { getLeads, upsertLead, addEvent, mergeVisitor } from "../js/db.js";
import { nextOwner, sendMessage } from "../js/signal.js";
import { propertyById, UNIVERSITIES } from "./data.js";
import { createVisitorStore } from "./visitor.js";

const TYPES = new Set(["listing_view", "room_saved", "price_view", "enquiry_started"]);
// Each of these is sent at most once per property in this browser session.
const ONCE_PER_SESSION = new Set(["listing_view", "price_view", "enquiry_started", "room_saved"]);
const IDENTITY_KEY = "staynear.visitor";
const SENT_KEY = "staynear.sent";
const DUPLICATE_MS = 500;
const RETRY_MS = 2000;

const lastCall = new Map();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Reading window.localStorage can itself throw when storage is blocked.
function storageArea(name) {
  try { return window[name] || null; } catch { return null; }
}
const local = storageArea("localStorage");
const session = storageArea("sessionStorage");
const store = createVisitorStore(local);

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

function remove(storage, key) {
  try { storage.removeItem(key); } catch { /* ignore */ }
}

// The signed-in person (name and phone), or null. Separate from the anonymous browser ID.
export const currentVisitor = () => readJson(local, IDENTITY_KEY, null);
export const consentChoice = () => store.consent();
export const visitorId = () => store.id();

function changed() {
  window.dispatchEvent(new CustomEvent("staynear:visitor"));
}

function updateIdentity(phone, patch) {
  const latest = currentVisitor();
  if (latest && latest.phone === phone) writeJson(local, IDENTITY_KEY, { ...latest, ...patch });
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
    updateIdentity(visitor.phone, { synced: true });
    return true;
  } catch {
    note("Could not reach Intent Radar. Your visit is not being tracked right now.");
    return false;
  }
}

let merging = null;
const failedMerges = new Set();

// Links this browser's anonymous events to the lead. Runs once per browser ID and phone; a failure is retried once, then logged.
function identify() {
  const id = store.id();
  const visitor = currentVisitor();
  if (!id || !visitor || !visitor.synced) return Promise.resolve(false);
  if (visitor.mergedId === id) return Promise.resolve(true);
  const attempt = `${id}|${visitor.phone}`;
  if (failedMerges.has(attempt)) return Promise.resolve(false);
  if (merging) return merging;

  merging = (async () => {
    for (let tries = 1; tries <= 2; tries++) {
      try {
        const merged = await mergeVisitor(id, visitor.phone);
        updateIdentity(visitor.phone, { mergedId: id, merged });
        changed();
        return true;
      } catch (err) {
        if (tries === 1) { await wait(RETRY_MS); continue; }
        failedMerges.add(attempt);
        console.warn("StayNear: could not link this browser's earlier activity to the lead.", err);
      }
    }
    return false;
  })().finally(() => { merging = null; });
  return merging;
}

export function setConsent(choice) {
  store.setConsent(choice);
  changed();
  if (choice === "accepted") identify();
}

export async function signIn({ name, phone }) {
  writeJson(local, IDENTITY_KEY, { name, phone, synced: false });
  changed();
  const linked = await ensureLead(currentVisitor());
  if (linked) await identify();
  return linked;
}

// A new person may use this device next, so they get a fresh anonymous ID.
export function signOut() {
  remove(local, IDENTITY_KEY);
  store.clearId();
  store.id();
  changed();
}

// Clears everything this demo stores and starts a fresh anonymous visitor.
// An accepted choice is kept; a declined one is cleared so the notice asks again.
export function resetVisitor() {
  try {
    Object.keys(local || {}).filter(k => k.startsWith("staynear.")).forEach(k => remove(local, k));
  } catch { /* ignore */ }
  remove(session, SENT_KEY);
  lastCall.clear();
  failedMerges.clear();
  store.clearId();
  if (store.consent() === "declined") store.clearConsent();
  store.id();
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
  const id = store.id();
  if (!id) return;
  const propertyId = detail.property_id || "";
  const key = `${type}|${propertyId}`;

  const now = Date.now();
  if (now - (lastCall.get(key) || 0) < DUPLICATE_MS) return;
  lastCall.set(key, now);

  const sent = new Set(readJson(session, SENT_KEY, []));
  if (ONCE_PER_SESSION.has(type) && sent.has(key)) return;
  sent.add(key);
  writeJson(session, SENT_KEY, [...sent]);

  const forget = () => {
    const again = new Set(readJson(session, SENT_KEY, []));
    again.delete(key);
    writeJson(session, SENT_KEY, [...again]);
  };

  // Signed in with a lead row: link earlier activity first, then send the phone too. Otherwise send it anonymously.
  const visitor = currentVisitor();
  const linked = visitor ? await ensureLead(visitor) : false;
  if (linked) await identify();

  const property = propertyById(propertyId);
  const ok = await insert({
    visitor_id: id,
    lead_phone: linked ? visitor.phone : null,
    source: "web",
    type,
    text: `Tracked from demo site: ${property ? property.name : "StayNear"}`,
    fields: {},
  });
  if (!ok) forget();
}

// An enquiry is read like a WhatsApp message through the same path as the board's signal console.
// It is sent even after a decline, because the visitor typed and sent it; only the browser ID is withheld.
export async function sendEnquiry({ name, phone, text }) {
  const visitor = currentVisitor() || { name, phone };
  const linked = await ensureLead(visitor);
  let owner = null;
  if (!linked) {
    try { owner = nextOwner(await getLeads()); } catch { owner = null; }
  }
  const result = await sendMessage({
    phone: visitor.phone,
    name: visitor.name,
    source: "whatsapp",
    text,
    isNew: !linked,
    owner,
    universities: Object.values(UNIVERSITIES).flat(),
  });
  // The message reached the database, so the lead row exists now.
  updateIdentity(visitor.phone, { synced: true });
  await identify();
  return result;
}

window.StayNear = {
  track,
  get visitor() { return currentVisitor(); },
  get visitorId() { return store.id(); },
};
