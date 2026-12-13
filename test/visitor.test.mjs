import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createVisitorStore, VISITOR_ID_KEY, CONSENT_KEY } from "../demo-site/visitor.js";
import { mergeRequest, mergeVisitor } from "../js/db.js";
import { CONFIG } from "../js/config.js";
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

describe("merge request", () => {
  test("updates events, filtered by visitor_id and a null lead_phone, setting only lead_phone", () => {
    const r = mergeRequest("0b7c4c1e-1111-4222-8333-444455556666", "+919812345678");
    assert.equal(r.method, "PATCH");
    assert.equal(r.path, "events?visitor_id=eq.0b7c4c1e-1111-4222-8333-444455556666&lead_phone=is.null");
    assert.deepEqual(r.body, { lead_phone: "+919812345678" });
  });

  test("encodes the ID so it cannot add filters", () => {
    assert.equal(mergeRequest("a&lead_phone=eq.x", "+1").path, "events?visitor_id=eq.a%26lead_phone%3Deq.x&lead_phone=is.null");
  });

  test("sends one PATCH to the events table with the publishable key in the apikey header only", async () => {
    const calls = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      calls.push({ url, options });
      return new Response(JSON.stringify([{ id: 1 }, { id: 2 }, { id: 3 }]), { status: 200 });
    };
    try {
      const merged = await mergeVisitor("vid-1", "+919812345678");
      assert.equal(merged, 3);
    } finally {
      globalThis.fetch = original;
    }
    assert.equal(calls.length, 1);
    const [{ url, options }] = calls;
    assert.equal(url, `${CONFIG.SUPABASE_URL}/rest/v1/events?visitor_id=eq.vid-1&lead_phone=is.null`);
    assert.equal(options.method, "PATCH");
    assert.deepEqual(JSON.parse(options.body), { lead_phone: "+919812345678" });
    assert.equal(options.headers.apikey, CONFIG.SUPABASE_KEY);
    assert.ok(CONFIG.SUPABASE_KEY.startsWith("sb_publishable_"));
    assert.equal(options.headers.Authorization, undefined);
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
      return new Response("[]", { status: 200 });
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

  test("accepted: anonymous events carry the visitor_id and a null lead_phone", async () => {
    tracker.setConsent("accepted");
    const id = tracker.visitorId();
    await tracker.track("price_view", { property_id: "p2" });
    assert.equal(sent.length, 1);
    assert.match(sent[0].url, /\/rest\/v1\/events$/);
    assert.equal(sent[0].method, "POST");
    assert.equal(sent[0].body.visitor_id, id);
    assert.equal(sent[0].body.lead_phone, null);
    assert.equal(sent[0].body.type, "price_view");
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
