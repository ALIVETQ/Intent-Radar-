import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SOURCE_NAMES, sourceLabel, sourceOf, originRows } from "../js/sources.js";
import { sendMessage, sendWebEvent, validateNewLead } from "../js/signal.js";
import { intakeTouch } from "../js/db.js";
import { CONFIG } from "../js/config.js";
import { scoreLead } from "../js/scoring.js";

const LANTERN = { id: "lantern-advisors", name: "Lantern Study Advisors", type: "counsellor" };
const json = body => new Response(JSON.stringify(body), { status: 200 });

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
  test("a request prefix reaches both n8n and the fallback", async () => {
    webhook = () => json({ ok: false });
    await sendMessage({ ...message, requestPrefix: "web-enquiry-" });
    assert.match(calls[0].body.request_id, /^web-enquiry-[0-9a-f-]{36}$/);
    assert.equal(calls[1].body.payload.request_id, calls[0].body.request_id);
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
  test("sources are listed in the console's order, with direct shown as Website", () => {
    assert.deepEqual(Object.values(SOURCE_NAMES),
      ["Counsellor", "Platform", "Referral", "Ambassador", "Website", "Google search", "Paid ad", "Unknown"]);
    assert.equal(sourceLabel({ ...old, lead_source: "direct" }), "Website");
    assert.equal(sourceLabel({ ...old, lead_source: "search" }), "Google search");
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
  test("stage_claim passes through only as one of the four stages, and stays missing when Gemini leaves it out", () => {
    const fields = extra => run({ text: JSON.stringify({ asked_housing: true, ...extra }) }).payload.fields;
    for (const stage of ["applied", "offer", "deposit_paid", "visa_granted"]) assert.equal(fields({ stage_claim: stage }).stage_claim, stage);
    for (const odd of [null, "null", "new", "enrolled", true]) assert.equal(fields({ stage_claim: odd }).stage_claim, null);
    assert.equal("stage_claim" in fields({}), false);
    assert.match(node("Message a model").parameters.messages.values[0].content, /eleven keys[^]*stage_claim:/);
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
