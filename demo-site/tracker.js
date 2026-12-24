// Sends StayNear activity to Intent Radar as web events, and links the visitor to a lead.
// Every write goes through intakeTouch in ../js/db.js, which uses the publishable key from ../js/config.js.
//
// Before sign-in, events carry only an anonymous browser ID (visitor_id) and no phone.
// Signing in or enquiring sends one touch that finds or creates the lead and links those events to it.
// Nothing is tracked until the visitor accepts, and nothing after a decline.

import { getLeads, getPartner, intakeTouch } from "../js/db.js";
import { nextOwner, sendMessage } from "../js/signal.js";
import { propertyById, UNIVERSITIES } from "./data.js";
import { createVisitorStore } from "./visitor.js";
import { createSourceStore, detectTouch, partnerParam, touchPayload } from "./source.js";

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
const sources = createSourceStore(local);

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
export const firstTouch = () => sources.first();
export const latestTouch = () => sources.latest();

function changed() {
  window.dispatchEvent(new CustomEvent("staynear:visitor"));
}

function updateIdentity(phone, patch) {
  const latest = currentVisitor();
  if (latest && latest.phone === phone) writeJson(local, IDENTITY_KEY, { ...latest, ...patch });
}

/* ---------- Where the visitor came from ---------- */

let arrival = null;

// Every write waits for this, so an early event cannot go out without its source.
const arrived = (async () => {
  const { search = "" } = window.location || {};
  const referrer = window.document ? window.document.referrer : "";
  const id = partnerParam(search);
  let partner = null;
  if (id) {
    try { partner = await getPartner(id); } catch { /* treated as an unknown partner */ }
  }
  arrival = detectTouch({ search, referrer, partner });
  sources.arrive(arrival);
  if (store.consent() === "accepted") sources.save();
  changed();
})();

// The source is only shared after the visitor accepts.
const origin = touch => (store.consent() === "accepted" ? touchPayload(touch) : {});

/* ---------- Linking the visitor to a lead ---------- */

// Refusals that will not change by trying again with the same details.
const REFUSED = new Set(["partner_contact", "invalid_contact", "phone_required"]);

const isLinked = (visitor, id) => Boolean(visitor && visitor.synced && (!id || visitor.mergedId === id));

let linking = null;

// Finds or creates the lead and links this browser's anonymous events to it, in one database call.
// Runs again when the visitor accepts tracking after signing in. Resolves to true once a lead exists.
function identify() {
  const visitor = currentVisitor();
  const id = store.id();
  if (!visitor || visitor.refused) return Promise.resolve(false);
  if (isLinked(visitor, id)) return Promise.resolve(true);
  if (linking) return linking.then(identify);

  linking = (async () => {
    await arrived;
    const request_id = crypto.randomUUID();
    for (let tries = 1; tries <= 2; tries++) {
      try {
        const owner = visitor.synced ? null : nextOwner(await getLeads());
        const saved = await intakeTouch({
          request_id, phone: visitor.phone, name: visitor.name, email: visitor.email, owner,
          visitor_id: id, ...origin(sources.first()),
        });
        updateIdentity(visitor.phone, { synced: true, leadPhone: saved.lead_phone, mergedId: id, merged: (visitor.merged || 0) + saved.merged_events });
        changed();
        return true;
      } catch (err) {
        if (REFUSED.has(err.code)) {
          updateIdentity(visitor.phone, { refused: true });
          note(err.message);
          return false;
        }
        if (tries === 1) { await wait(RETRY_MS); continue; }
        console.warn("StayNear: could not link this visitor to a lead.", err);
        note("Could not reach Intent Radar. Your visit is not linked to you right now.");
      }
    }
    return Boolean(visitor.synced);
  })();
  const running = linking;
  running.finally(() => { if (linking === running) linking = null; });
  return running;
}

export function setConsent(choice) {
  store.setConsent(choice);
  if (choice === "accepted") sources.save();
  else sources.clearSaved();
  changed();
  if (choice === "accepted") identify();
}

export function signIn({ name, phone, email = "" }) {
  writeJson(local, IDENTITY_KEY, { name, phone, email, synced: false });
  changed();
  return identify();
}

// A new person may use this device next, so they get a fresh anonymous ID and source.
function startFresh() {
  store.clearId();
  store.id();
  sources.restart(arrival);
  if (store.consent() === "accepted") sources.save();
  changed();
}

export function signOut() {
  remove(local, IDENTITY_KEY);
  startFresh();
}

// Clears everything this demo stores and starts a fresh anonymous visitor.
// An accepted choice is kept; a declined one is cleared so the notice asks again.
export function resetVisitor() {
  try {
    Object.keys(local || {}).filter(k => k.startsWith("staynear.")).forEach(k => remove(local, k));
  } catch { /* ignore */ }
  remove(session, SENT_KEY);
  lastCall.clear();
  if (store.consent() === "declined") store.clearConsent();
  startFresh();
}

// Both tries carry the same request_id, so an event that was saved but not confirmed is not saved again.
async function insert(payload) {
  try {
    return await intakeTouch(payload);
  } catch {
    await wait(RETRY_MS);
    try {
      return await intakeTouch(payload);
    } catch {
      note("Could not save that activity. Browsing still works.");
      return null;
    }
  }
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

  // Signed in with a lead: send the phone too. Otherwise send it anonymously.
  await arrived;
  const linked = await identify();
  // If someone else took over meanwhile, this event stays with the old browser ID.
  const visitor = linked && store.id() === id ? currentVisitor() : null;

  const property = propertyById(propertyId);
  const saved = await insert({
    request_id: crypto.randomUUID(),
    visitor_id: id,
    phone: visitor ? visitor.phone : null,
    source: "web",
    type,
    text: `Tracked from demo site: ${property ? property.name : "StayNear"}`,
    fields: {},
    ...origin(sources.latest()),
  });
  if (!saved) forget();
}

// An enquiry is read like a WhatsApp message through the same path as the board's signal console.
// It is sent even after a decline, because the visitor typed and sent it; the browser ID and source are withheld.
export async function sendEnquiry({ name, phone, text }) {
  const before = currentVisitor();
  if (before && before.phone !== phone) {
    // Someone else is using this device: a fresh browser ID, but the same visit, so the source stays.
    store.clearId();
    signIn({ name, phone });
  }
  const { email } = currentVisitor() || {};
  const linked = await identify();
  let owner = null;
  if (!linked) {
    try { owner = nextOwner(await getLeads()); } catch { owner = null; }
  }
  const id = store.id();
  const result = await sendMessage({
    phone,
    name,
    email,
    source: "whatsapp",
    text,
    owner,
    visitorId: id,
    origin: origin(linked ? sources.latest() : sources.first()),
    universities: Object.values(UNIVERSITIES).flat(),
  });
  // The message reached the database, so the lead exists now.
  updateIdentity(phone, { synced: true, leadPhone: result.leadPhone, merged: ((currentVisitor() || {}).merged || 0) + result.merged });
  await identify();
  return result;
}

window.StayNear = {
  track,
  get visitor() { return currentVisitor(); },
  get visitorId() { return store.id(); },
};
