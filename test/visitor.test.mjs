import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createVisitorStore, VISITOR_ID_KEY, CONSENT_KEY } from "../demo-site/visitor.js";
import { countAnonymousVisitors, leadEvents } from "../js/visitors.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Behaves like window.localStorage: items are own keys, so Object.keys lists them.
function fakeStorage() {
  const methods = {
    getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; },
    setItem(key, value) { this[key] = String(value); },
    removeItem(key) { delete this[key]; },
    clear() { for (const key of Object.keys(this)) delete this[key]; },
  };
  return Object.create(methods);
}

const brokenStorage = {
  getItem() { throw new Error("blocked"); },
  setItem() { throw new Error("blocked"); },
  removeItem() { throw new Error("blocked"); },
};

describe("visitor ID", () => {
  test("no ID before a choice is made", () => {
    const storage = fakeStorage();
    const store = createVisitorStore(storage);
    assert.equal(store.consent(), null);
    assert.equal(store.id(), null);
    assert.equal(storage.getItem(VISITOR_ID_KEY), null);
  });

  test("accepting creates a random UUID, stores it under staynear_visitor_id, and keeps it", () => {
    const storage = fakeStorage();
    const store = createVisitorStore(storage);
    store.setConsent("accepted");
    const id = store.id();
    assert.match(id, UUID);
    assert.equal(storage.getItem(VISITOR_ID_KEY), id);
    assert.equal(storage.getItem(CONSENT_KEY), "accepted");
    assert.equal(store.id(), id);
    assert.equal(createVisitorStore(storage).id(), id, "a new page load reads the same ID");
  });

  test("uses crypto.randomUUID once per visitor", () => {
    let calls = 0;
    const store = createVisitorStore(fakeStorage(), () => `id-${++calls}`);
    store.setConsent("accepted");
    store.id();
    store.id();
    assert.equal(calls, 1);
  });

  test("falls back to an in-memory ID when storage throws", () => {
    const store = createVisitorStore(brokenStorage);
    store.setConsent("accepted");
    const id = store.id();
    assert.match(id, UUID);
    assert.equal(store.id(), id);
  });

  test("falls back to an in-memory ID when there is no storage at all", () => {
    const store = createVisitorStore(null);
    store.setConsent("accepted");
    assert.match(store.id(), UUID);
  });

  test("declining creates no ID and removes an existing one", () => {
    const storage = fakeStorage();
    const store = createVisitorStore(storage);
    store.setConsent("declined");
    assert.equal(store.id(), null);
    store.setConsent("accepted");
    assert.ok(store.id());
    store.setConsent("declined");
    assert.equal(store.id(), null);
    assert.equal(storage.getItem(VISITOR_ID_KEY), null);
  });
});

describe("tracker", () => {
  const local = fakeStorage();
  const session = fakeStorage();
  const sent = [];
  let tracker;
  let originalFetch;

  beforeEach(async () => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, options = {}) => {
      sent.push({ url: String(url), method: options.method || "GET", body: options.body ? JSON.parse(options.body) : null });
      const reply = String(url).includes("/rpc/") ? { ok: true, lead_phone: null, merged_events: 0 } : [];
      return new Response(JSON.stringify(reply), { status: 200 });
    };
    if (!tracker) {
      const win = new EventTarget();
      win.localStorage = local;
      win.sessionStorage = session;
      globalThis.window = win;
      tracker = await import("../demo-site/tracker.js");
    }
    local.clear();
    session.clear();
    tracker.resetVisitor();
    sent.length = 0;
  });

  afterEach(() => { globalThis.fetch = originalFetch; });

  test("before a choice: no ID and no events", async () => {
    await tracker.track("listing_view", { property_id: "p1" });
    assert.equal(tracker.visitorId(), null);
    assert.equal(sent.length, 0);
  });

  test("declined: no ID stored and no events sent", async () => {
    tracker.setConsent("declined");
    await tracker.track("listing_view", { property_id: "p1" });
    await tracker.track("room_saved", { property_id: "p1" });
    assert.equal(tracker.visitorId(), null);
    assert.equal(local.getItem(VISITOR_ID_KEY), null);
    assert.equal(sent.length, 0);
  });

  test("accepted: anonymous events carry the visitor_id and no phone", async () => {
    tracker.setConsent("accepted");
    const id = tracker.visitorId();
    await tracker.track("price_view", { property_id: "p2" });
    assert.equal(sent.length, 1);
    assert.match(sent[0].url, /\/rest\/v1\/rpc\/intake_touch$/);
    assert.equal(sent[0].method, "POST");
    assert.equal(sent[0].body.payload.visitor_id, id);
    assert.equal(sent[0].body.payload.phone, null);
    assert.equal(sent[0].body.payload.type, "price_view");
  });

  test("the source is sent after accepting, and withheld after a decline", async () => {
    tracker.setConsent("accepted");
    await tracker.track("listing_view", { property_id: "p3" });
    assert.equal(sent[0].body.payload.lead_source, "direct");

    tracker.setConsent("declined");
    assert.equal(local.getItem("staynear_source"), null);
    sent.length = 0;
    await tracker.signIn({ name: "Asha", phone: "+919812345678" });
    const touch = sent.find(s => s.url.includes("/rpc/")).body.payload;
    assert.equal(touch.phone, "+919812345678");
    assert.equal(touch.visitor_id, null);
    for (const key of ["lead_source", "partner_id", "referrer_phone", "utm"]) assert.equal(key in touch, false);
  });

  test("signing in links the browser ID to the lead in one call", async () => {
    tracker.setConsent("accepted");
    await tracker.signIn({ name: "Asha", phone: "+919812345678", email: "a@x.com" });
    const touches = sent.filter(s => s.url.includes("/rpc/"));
    assert.equal(touches.length, 1);
    assert.equal(touches[0].body.payload.visitor_id, tracker.visitorId());
    assert.equal(touches[0].body.payload.email, "a@x.com");
    assert.equal(touches[0].body.payload.type, undefined, "a sign-in is not an event");
  });

  test("an enquiry with another phone switches to that person and keeps the partner source", async () => {
    // The partner link was opened on an earlier page, so only the saved source knows it.
    const partner = { lead_source: "counsellor", partner_id: "lantern-advisors" };
    const page = fakeStorage();
    page.setItem(CONSENT_KEY, "accepted");
    page.setItem("staynear_source", JSON.stringify({ first: partner, latest: partner }));
    window.localStorage = page;
    const site = await import("../demo-site/tracker.js?switch");
    window.localStorage = local;

    await site.signIn({ name: "Asha", phone: "+919812345678", email: "asha@x.com" });
    const ashaId = site.visitorId();
    await site.sendEnquiry({ name: "Asha", phone: "+919812345678", text: "hi" });
    assert.equal(site.visitorId(), ashaId, "the same phone changes nothing");

    sent.length = 0;
    await site.sendEnquiry({ name: "Ben", phone: "+447700900300", text: "hello" });
    assert.equal(site.currentVisitor().phone, "+447700900300");
    assert.notEqual(site.visitorId(), ashaId);
    const touches = sent.filter(s => s.url.includes("/rpc/")).map(s => s.body.payload);
    assert.ok(touches.some(t => t.text === "hello"));
    for (const t of touches) {
      assert.deepEqual([t.name, t.phone, t.visitor_id], ["Ben", "+447700900300", site.visitorId()]);
      assert.deepEqual([t.lead_source, t.partner_id], ["counsellor", "lantern-advisors"]);
      assert.ok(!t.email, "the first person's email is not carried over");
    }
  });

  test("reset starts a fresh anonymous visitor", () => {
    tracker.setConsent("accepted");
    const before = tracker.visitorId();
    tracker.resetVisitor();
    const after = tracker.visitorId();
    assert.match(after, UUID);
    assert.notEqual(after, before);
  });
});

describe("board: anonymous visitors", () => {
  const NOW = new Date("2026-12-14T12:00:00Z");
  const ago = minutes => new Date(NOW.getTime() - minutes * 60_000).toISOString();
  const anon = (visitor_id, minutes) => ({ id: Math.random(), visitor_id, lead_phone: null, source: "web", type: "listing_view", created_at: ago(minutes) });

  test("counts distinct anonymous browser IDs active in the last 30 minutes", () => {
    const events = [anon("a", 1), anon("a", 2), anon("b", 29), anon("c", 31)];
    assert.equal(countAnonymousVisitors(events, NOW), 2);
  });

  test("never counts a visitor who has been merged into a lead", () => {
    const events = [
      anon("a", 5),
      { ...anon("a", 4), lead_phone: "+919800000001" },
      anon("b", 3),
    ];
    assert.equal(countAnonymousVisitors(events, NOW), 1);
  });

  test("ignores events with no visitor_id and bad timestamps", () => {
    const events = [{ lead_phone: null, created_at: ago(1) }, { ...anon("x", 1), created_at: "not a date" }];
    assert.equal(countAnonymousVisitors(events, NOW), 0);
    assert.equal(countAnonymousVisitors([], NOW), 0);
  });

  test("anonymous events never reach scoring", () => {
    const events = [anon("a", 1), { ...anon("a", 1), lead_phone: "" }, { lead_phone: "+919800000001", created_at: ago(1) }];
    assert.deepEqual(leadEvents(events).map(e => e.lead_phone), ["+919800000001"]);
  });
});
