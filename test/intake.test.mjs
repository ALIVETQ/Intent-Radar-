import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { detectTouch, createSourceStore, carryParams, touchPayload, SOURCE_KEY } from "../demo-site/source.js";
import { sourceLabel, sourceOf, originRows } from "../js/sources.js";
import { sendMessage, sendWebEvent, validateNewLead } from "../js/signal.js";
import { intakeTouch } from "../js/db.js";
import { CONFIG } from "../js/config.js";
import { scoreLead } from "../js/scoring.js";

const LANTERN = { id: "lantern-advisors", name: "Lantern Study Advisors", type: "counsellor" };
const json = body => new Response(JSON.stringify(body), { status: 200 });

function fakeStorage() {
  const map = new Map();
  return { map, getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
}

describe("source detection", () => {
  const source = options => detectTouch(options).lead_source;

  test("a known partner gives its own type, whatever else is in the link", () => {
    for (const type of ["counsellor", "platform", "ambassador"]) {
      assert.equal(source({ search: "?partner=x&utm_medium=cpc&ref=919812345678", partner: { id: "x", name: "X", type } }), type);
    }
  });
  test("ref gives referral, with or without an escaped plus", () => {
    for (const ref of ["+919812345678", "%2B919812345678", "919812345678"]) {
      const touch = detectTouch({ search: `?ref=${ref}` });
      assert.equal(touch.lead_source, "referral");
      assert.equal(touch.referrer_phone, "+919812345678");
    }
  });
  test("utm_medium cpc or paid gives paid, and utm values are kept", () => {
    assert.equal(source({ search: "?utm_medium=cpc" }), "paid");
    const touch = detectTouch({ search: "?utm_medium=Paid&utm_source=meta", referrer: "https://www.google.com/" });
    assert.equal(touch.lead_source, "paid");
    assert.deepEqual(touch.utm, { utm_source: "meta", utm_medium: "Paid" });
  });
  test("a search engine referrer gives search; lookalikes do not", () => {
    assert.equal(source({ referrer: "https://www.google.co.uk/" }), "search");
    assert.equal(source({ referrer: "https://duckduckgo.com/" }), "search");
    assert.equal(source({ referrer: "https://notgoogle.com/" }), "direct");
    assert.equal(source({ referrer: "https://google.evil.example/x" }), "direct");
  });
  test("everything else is direct, including an unknown partner or a bad ref", () => {
    for (const search of ["", "?partner=nobody", "?ref=12", "?utm_medium=email"]) assert.equal(source({ search }), "direct");
  });
});

describe("remembering the first touch", () => {
  const partner = detectTouch({ search: "?partner=lantern-advisors", partner: LANTERN });
  const direct = detectTouch();
  const paid = detectTouch({ search: "?utm_medium=cpc" });

  test("before consent it stays in memory", () => {
    const storage = fakeStorage();
    const store = createSourceStore(storage);
    store.arrive(partner);
    assert.equal(store.first().lead_source, "counsellor");
    assert.equal(storage.map.size, 0);
  });
  test("after consent it survives new pages; the first never changes and the latest follows", () => {
    const storage = fakeStorage();
    const store = createSourceStore(storage);
    store.arrive(partner);
    store.save();
    const later = createSourceStore(storage);
    later.arrive(direct);
    assert.equal(later.latest().lead_source, "counsellor", "a plain direct visit says nothing new");
    later.arrive(paid);
    assert.equal(later.first().lead_source, "counsellor");
    assert.equal(later.latest().lead_source, "paid");
  });
  test("declining removes it", () => {
    const storage = fakeStorage();
    const store = createSourceStore(storage);
    store.arrive(partner);
    store.save();
    store.clearSaved();
    assert.equal(storage.getItem(SOURCE_KEY), null);
  });
  test("links carry only the source parameters", () => {
    assert.equal(carryParams("https://x.test/city.html?city=leeds", "?partner=a&ref=%2B919812345678&other=1"),
      "https://x.test/city.html?city=leeds&partner=a&ref=%2B919812345678");
  });
  test("the partner's name is for display and is not sent", () => {
    assert.deepEqual(Object.keys(touchPayload(partner)), ["lead_source", "partner_id", "referrer_phone", "utm"]);
    assert.deepEqual(touchPayload(null), {});
  });
});

describe("one request_id per action", () => {
  const original = globalThis.fetch;
  let calls;
  let webhook;
  const message = { phone: "+919812345678", source: "whatsapp", text: "Is a room available?", origin: { lead_source: "platform", partner_id: "campuskite" } };

  beforeEach(() => {
    calls = [];
    globalThis.fetch = async (url, options = {}) => {
      calls.push({ url: String(url), headers: options.headers, body: JSON.parse(options.body) });
      if (String(url) === CONFIG.N8N_WEBHOOK_URL) return webhook();
      return json({ ok: true, lead_phone: "+919812345678", merged_events: 0 });
    };
  });
  afterEach(() => { globalThis.fetch = original; });

  test("the fallback reuses the webhook's request_id and source", async () => {
    webhook = () => { throw new Error("aborted"); };
    const result = await sendMessage(message);
    assert.equal(result.readBy, "LOCAL RULES");
    const [toN8n, toDatabase] = calls;
    assert.match(toN8n.body.request_id, /^[0-9a-f-]{36}$/);
    assert.equal(toDatabase.body.payload.request_id, toN8n.body.request_id);
    assert.match(toDatabase.url, /\/rpc\/intake_touch$/);
    for (const body of [toN8n.body, toDatabase.body.payload]) {
      assert.equal(body.lead_source, "platform");
      assert.equal(body.partner_id, "campuskite");
    }
    assert.equal(toDatabase.body.payload.type, "message");
    assert.equal(toDatabase.body.payload.fields.asked_housing, true);
  });
  test("when n8n answers, the page writes nothing", async () => {
    webhook = () => json([{ ok: true, event_id: 1, lead_phone: "+919800000001", fields: {} }]);
    const result = await sendMessage(message);
    assert.equal(calls.length, 1);
    assert.equal(result.leadPhone, "+919800000001");
  });
  test("a message saved without being read is not credited to Gemini", async () => {
    webhook = () => json({ ok: true, read: false, fields: {} });
    assert.notEqual((await sendMessage(message)).readBy, "GEMINI");
  });
  test("two actions get two ids", async () => {
    await sendWebEvent({ phone: "+919812345678", type: "listing_view" });
    await sendWebEvent({ phone: "+919812345678", type: "listing_view" });
    assert.notEqual(calls[0].body.payload.request_id, calls[1].body.payload.request_id);
  });
  test("a refusal is thrown with its code, and the key goes in the apikey header only", async () => {
    globalThis.fetch = async (url, options) => {
      calls.push(options.headers);
      return json({ ok: false, code: "partner_contact", error: "Belongs to a partner." });
    };
    await assert.rejects(intakeTouch({ phone: "+447700900101" }), { code: "partner_contact", message: "Belongs to a partner." });
    assert.equal(calls[0].apikey, CONFIG.SUPABASE_KEY);
    assert.ok(CONFIG.SUPABASE_KEY.startsWith("sb_publishable_"));
    assert.equal(calls[0].Authorization, undefined);
  });
});

describe("board: source", () => {
  const old = { phone: "+919800000001", name: "Old lead", crm_stage: "new" };

  test("a lead from before Part 1 still renders and scores", () => {
    assert.equal(sourceOf(old), "unknown");
    assert.equal(sourceLabel(old), "Source unknown");
    assert.deepEqual(originRows(old).map(r => r.value), ["Unknown", "+919800000001"]);
    assert.equal(scoreLead(old, [], new Date()).bucket, "Low");
  });
  test("label and drawer rows show the partner by name", () => {
    const lead = { ...old, lead_source: "counsellor", latest_source: "paid", partner_id: LANTERN.id, needs_review: true };
    assert.equal(sourceLabel(lead, [LANTERN]), "Counsellor · Lantern Study Advisors");
    const rows = originRows(lead, [LANTERN], [
      { lead_phone: old.phone, value: old.phone }, { lead_phone: old.phone, value: "a@x.com" }, { lead_phone: "+1", value: "other" },
    ]);
    assert.deepEqual(Object.fromEntries(rows.map(r => [r.label, r.value])), {
      "First source": "Counsellor", "Latest source": "Paid ad", Partner: "Lantern Study Advisors", "Matched contacts": "+919800000001, a@x.com",
    });
  });
  test("email is optional, but must look like one", () => {
    assert.deepEqual(validateNewLead("A", "+919812345678", ""), {});
    assert.ok(validateNewLead("A", "+919812345678", "nope").email);
  });
});

describe("n8n/intent-radar-intake.json", () => {
  const file = readFileSync(new URL("../n8n/intent-radar-intake.json", import.meta.url), "utf8");
  const { nodes, connections } = JSON.parse(file);
  const node = name => nodes.find(n => n.name === name);
  const code = node("Build payload").parameters.jsCode;
  const body = { request_id: "r1", phone: "+919812345678", source: "whatsapp", text: "hi", partner_id: "campuskite" };
  const run = reply => new Function("$", "$input", code)(
    () => ({ first: () => ({ json: { body } }) }), { first: () => (reply === undefined ? undefined : { json: reply }) })[0].json;

  test("reads Gemini's JSON, even inside a code fence, and passes the source through", () => {
    const out = run({ content: { parts: [{ text: '```json\n{"asked_housing":true,"move_in_days":"21","status":"odd"}\n```' }] } });
    assert.equal(out.read, true);
    assert.equal(out.payload.fields.move_in_days, 21);
    assert.equal(out.payload.fields.budget_gbp, null);
    assert.equal(out.payload.fields.status, "active");
    assert.equal(out.payload.partner_id, "campuskite");
    assert.equal(out.payload.request_id, "r1");
    assert.equal(out.payload.type, "message");
  });
  test("if Gemini fails, the message goes on with empty fields", () => {
    for (const reply of [undefined, {}, { error: "quota" }, { text: "sorry, no" }]) {
      const out = run(reply);
      assert.equal(out.read, false);
      assert.deepEqual(out.payload.fields, {});
      assert.equal(out.payload.text, "hi");
    }
  });
  test("every node is wired, and the webhook is the one the page calls", () => {
    const next = Object.values(connections).flatMap(c => c.main.flat()).map(c => c.node);
    assert.deepEqual([...next, "Webhook"].sort(), nodes.map(n => n.name).sort());
    assert.ok(CONFIG.N8N_WEBHOOK_URL.endsWith(`/webhook/${node("Webhook").parameters.path}`));
    assert.ok(node("Call intake_touch").parameters.url.startsWith(CONFIG.SUPABASE_URL));
  });
  test("the export holds no secret keys", () => {
    assert.doesNotMatch(file, /sb_secret|eyJ|AIza/);
  });
});
