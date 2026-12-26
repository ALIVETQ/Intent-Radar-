// Runs supabase/schema.sql, part1.sql, auto-stage.sql, queue.sql, queue2.sql and demo-reset.sql on a throwaway local Postgres. It never contacts Supabase.
// Skipped unless embedded-postgres and pg are installed (see README). INTAKE_DB_MODULES can point to a folder that has them.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { extractFields } from "../js/signal.js";
import { claimAnswer, stageClaim, stageEventTitle } from "../js/stages.js";
import { EXPECTED, readDemo } from "../supabase/demo-expected.js";

async function load(name) {
  try {
    const base = process.env.INTAKE_DB_MODULES;
    const module = await import(base ? pathToFileURL(createRequire(join(base, "x.js")).resolve(name)).href : name);
    return module.default;
  } catch {
    return null;
  }
}
const EmbeddedPostgres = await load("embedded-postgres");
const pg = await load("pg");
const skip = EmbeddedPostgres && pg ? false : "embedded-postgres and pg are not installed";

const sqlFile = name => readFileSync(new URL(`../supabase/${name}`, import.meta.url), "utf8");
const freePort = () => new Promise(resolve => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

const WEB = { source: "web", type: "listing_view" };
const WHATSAPP = { source: "whatsapp", type: "message", text: "hi" };
const ROUNDS = 40;

describe("intake_touch on a local database", { skip }, () => {
  let server, port, admin, page, n8n;
  let requests = 0;
  let phones = 0;

  const connect = async role => {
    const client = new pg.Client({ host: "localhost", port, user: "postgres", password: "local", database: "postgres" });
    await client.connect();
    if (role) await client.query(`set role ${role}`);
    return client;
  };
  // Like the site, every call runs as the anon role under row-level security.
  const touch = async (payload, client = page) =>
    (await client.query("select intake_touch($1) as r", [{ request_id: `r${++requests}`, ...payload }])).rows[0].r;
  const newPhone = () => `+9198110${String(++phones).padStart(5, "0")}`;
  const lead = async phone => (await page.query("select * from leads where phone = $1", [phone])).rows[0];
  const count = async (from, values = []) => (await page.query(`select count(*)::int as n from ${from}`, values)).rows[0].n;
  const raw = async id => (await page.query("select * from intake_raw where request_id = $1", [id])).rows[0];

  before(async () => {
    port = await freePort();
    server = new EmbeddedPostgres({
      databaseDir: mkdtempSync(join(tmpdir(), "intake-db-")), user: "postgres", password: "local", port,
      persistent: false, onLog() {}, onError() {},
    });
    await server.initialise();
    await server.start();
    admin = await connect();
    await admin.query("create role anon nologin");
    await admin.query(sqlFile("schema.sql"));
    await admin.query(`
      alter table leads enable row level security;
      alter table events enable row level security;
      create policy demo on leads for all to anon using (true) with check (true);
      create policy demo on events for all to anon using (true) with check (true);
      grant usage on schema public to anon;
      grant all on leads, events to anon;
      insert into leads (phone, name, crm_stage) values ('+919800000001', 'Aarav', 'offer'), ('+0000000000003', 'Odd', 'new'), ('+919800000003', 'Vikram', 'applied');
      insert into events (lead_phone, source, type) values ('+919800000001', 'web', 'listing_view');`);
  });

  after(async () => {
    for (const client of [admin, page, n8n]) if (client) await client.end();
    if (server) await server.stop();
  });

  test("the SQL runs twice, keeps old leads and registers their phones", async () => {
    const snapshot = async () => {
      const parts = [];
      for (const q of ["leads order by phone", "events order by id", "partners order by id", "lead_identities order by value"]) {
        parts.push((await admin.query(`select * from ${q}`)).rows);
      }
      return JSON.stringify(parts);
    };
    await admin.query(sqlFile("part1.sql"));
    const once = await snapshot();
    await admin.query(sqlFile("part1.sql"));
    assert.equal(await snapshot(), once);
    page = await connect("anon");
    n8n = await connect("anon");
    const leads = (await page.query("select * from leads")).rows;
    assert.equal(leads.length, 3);
    assert.ok(leads.every(l => l.lead_source === "unknown" && l.needs_review === false));
    assert.equal(await count("lead_identities"), 3);
    assert.equal(await count("partners"), 3);
  });

  test("a new lead from each source", async () => {
    for (const lead_source of ["search", "paid", "counsellor", "platform", "referral", "ambassador", "direct", "unknown"]) {
      const phone = newPhone();
      const r = await touch({ ...WEB, phone, lead_source });
      assert.equal(r.is_new, true);
      assert.equal((await lead(phone)).lead_source, lead_source);
    }
  });

  test("web then WhatsApp on one phone: one lead, two touches, first source kept", async () => {
    const phone = newPhone();
    await touch({ ...WEB, phone: phone.replace("+91", "+91 ").replace(/(\d{5})$/, "-$1"), lead_source: "search" });
    const r = await touch({ ...WHATSAPP, phone: phone.slice(1), lead_source: "direct" });
    assert.equal(r.matched_by, "phone");
    assert.equal(await count("events where lead_phone = $1", [phone]), 2);
    const l = await lead(phone);
    assert.deepEqual([l.lead_source, l.latest_source], ["search", "direct"]);
  });

  test("a message with no source keeps the latest source; the next known one replaces it", async () => {
    const phone = newPhone();
    const sources = async () => {
      const l = await lead(phone);
      return [l.lead_source, l.latest_source];
    };
    await touch({ ...WHATSAPP, phone });
    assert.deepEqual(await sources(), ["unknown", "unknown"], "nothing known yet");
    await touch({ ...WEB, phone, lead_source: "search" });
    await touch({ ...WEB, phone, lead_source: "paid" });
    await touch({ ...WHATSAPP, phone });
    assert.deepEqual(await sources(), ["search", "paid"]);
    await touch({ ...WHATSAPP, phone, lead_source: "direct" });
    assert.deepEqual(await sources(), ["search", "direct"]);
  });

  test("the same email with a new phone matches the same lead", async () => {
    const [first, second] = [newPhone(), newPhone()];
    await touch({ ...WEB, phone: first, email: " Same@X.com " });
    const r = await touch({ ...WHATSAPP, phone: second, email: "same@x.com" });
    assert.deepEqual([r.lead_phone, r.matched_by, r.is_new], [first, "email", false]);
    assert.equal(await lead(second), undefined);
    assert.equal((await touch({ ...WHATSAPP, phone: second })).lead_phone, first, "the new phone now matches too");
  });

  test("a partner's phone never matches and creates no lead", async () => {
    const before = await count("leads");
    const r = await touch({ ...WHATSAPP, phone: "+44 7700 900101" });
    assert.equal(r.code, "partner_contact");
    assert.equal(await count("leads"), before);
    const row = await raw(r.request_id);
    assert.equal(row.status, "failed");
    assert.match(row.error, /belongs to a partner/);
    const student = await touch({ ...WHATSAPP, phone: "+447700900101", email: "same@x.com" });
    assert.equal(student.matched_by, "email", "the student's own email still counts");
    assert.equal(await count("lead_identities where value = '+447700900101'"), 0);
  });

  test("phone and email of two leads: the phone wins and the lead needs review", async () => {
    const [a, b] = [newPhone(), newPhone()];
    await touch({ ...WEB, phone: a });
    await touch({ ...WEB, phone: b, email: "b@x.com" });
    const r = await touch({ ...WHATSAPP, phone: a, email: "b@x.com" });
    assert.deepEqual([r.lead_phone, r.needs_review], [a, true]);
    const l = await lead(a);
    assert.match(l.review_reason, /belongs to lead/);
    assert.equal(l.email, null);
    assert.ok(await lead(b), "nothing was merged");
  });

  test("an old lead's unknown source is replaced once, together with its partner", async () => {
    await touch({ ...WHATSAPP, phone: "+919800000003", partner_id: "campuskite" });
    await touch({ ...WHATSAPP, phone: "+919800000003", partner_id: "lantern-advisors" });
    const l = await lead("+919800000003");
    assert.deepEqual([l.lead_source, l.partner_id, l.latest_source], ["platform", "campuskite", "counsellor"]);
  });

  test("the same request_id twice saves one event and gives the same answer", async () => {
    const payload = { ...WHATSAPP, phone: newPhone(), request_id: "twice" };
    const [a, b] = [await touch(payload), await touch(payload)];
    assert.equal(a.event_id, b.event_id);
    assert.deepEqual([a.duplicate, b.duplicate, b.is_new], [false, true, true]);
    assert.equal(await count("events where request_id = 'twice'"), 1);
  });

  test("anonymous events have no lead until sign-in links them", async () => {
    const phone = newPhone();
    const anonymous = await touch({ ...WEB, visitor_id: "v1", lead_source: "paid" });
    assert.deepEqual([anonymous.matched_by, anonymous.lead_phone], ["anonymous", null]);
    const signIn = await touch({ visitor_id: "v1", phone, name: "N", lead_source: "paid" });
    assert.deepEqual([signIn.merged_events, signIn.event_id], [1, null]);
  });

  test("a stage change moves the stage and is not a source touch", async () => {
    const r = await touch({ phone: "+919800000001", source: "crm", type: "stage_change", fields: { stage: "deposit_paid" } });
    assert.equal(r.ok, true);
    const l = await lead("+919800000001");
    assert.deepEqual([l.crm_stage, l.latest_source], ["deposit_paid", null]);
    assert.equal((await touch({ phone: newPhone(), source: "crm", type: "stage_change" })).code, "lead_not_found");
  });

  test("bad input is recorded, and the same request can be sent again once fixed", async () => {
    assert.equal((await touch({ ...WHATSAPP, phone: "9811100011" })).code, "invalid_contact");
    assert.equal((await touch(WHATSAPP)).code, "no_contact");
    assert.equal((await touch({ ...WHATSAPP, email: "nobody@x.com" })).code, "phone_required");
    assert.equal((await touch({ phone: newPhone(), source: "fax", type: "x" })).code, "invalid_event");
    await touch({ ...WHATSAPP, phone: "", request_id: "again" });
    assert.equal((await touch({ ...WHATSAPP, phone: newPhone(), request_id: "again" })).ok, true);
  });

  test("a database error undoes the whole touch and is recorded", async () => {
    await admin.query("alter table events add constraint boom check (text <> 'boom')");
    const phone = newPhone();
    const r = await touch({ ...WHATSAPP, phone, text: "boom" });
    assert.equal(r.code, "database_error");
    assert.equal(await lead(phone), undefined);
    assert.equal((await raw(r.request_id)).status, "failed");
  });

  test("leads written directly by the old site still match, and can be deleted", async () => {
    const phone = newPhone();
    await page.query("insert into leads (phone, name) values ($1, 'Old')", [phone]);
    await page.query("insert into events (lead_phone, source, type) values ($1, 'web', 'listing_view')", [phone]);
    assert.equal((await touch({ ...WHATSAPP, phone })).is_new, false);
    await page.query("delete from events where lead_phone = $1", [phone]);
    await page.query("delete from leads where phone = $1", [phone]);
  });

  test(`two requests at the same moment never make duplicates (${ROUNDS} rounds)`, async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const phone = newPhone();
      const pair = await Promise.all([touch({ ...WEB, phone }), touch({ ...WHATSAPP, phone }, n8n)]);
      assert.equal(pair.filter(r => r.is_new).length, 1);
      assert.equal(await count("events where lead_phone = $1", [phone]), 2);

      const same = { ...WHATSAPP, phone: newPhone(), request_id: `same-${i}` };
      await Promise.all([touch(same), touch(same, n8n)]);
      assert.equal(await count("events where request_id = $1", [same.request_id]), 1);

      const email = `pair${i}@x.com`;
      const [a, b] = await Promise.all([touch({ ...WHATSAPP, phone: newPhone(), email }), touch({ ...WHATSAPP, phone: newPhone(), email }, n8n)]);
      assert.equal(a.lead_phone, b.lead_phone);
    }
  });

  // Everything below also runs with this version of intake_touch.
  describe("supabase/auto-stage.sql", () => {
    const say = (phone, fields, extra = {}) => touch({ ...WHATSAPP, phone, fields, ...extra });
    const stage = async phone => (await lead(phone)).crm_stage;
    const events = async phone => (await page.query("select * from events where lead_phone = $1 order by created_at, id", [phone])).rows;
    const answer = async (phone, action) => touch({ ...claimAnswer(stageClaim(await lead(phone), await events(phone)), action), phone });

    test("until it runs, a claim is saved and the stage stays", async () => {
      const phone = newPhone();
      assert.equal((await say(phone, { stage_claim: "offer" })).ok, true);
      assert.deepEqual([await stage(phone), (await events(phone)).length], ["new", 1]);
    });

    test("it is part1's function with lines added and none changed", () => {
      const body = name => { const sql = sqlFile(name).replace(/\r/g, ""); const at = sql.indexOf("create or replace function public.intake_touch"); return sql.slice(at, sql.indexOf("\n$$;", at)).split("\n"); };
      const added = body("auto-stage.sql");
      let next = 0;
      for (const line of body("part1.sql")) {
        next = added.indexOf(line, next) + 1;
        assert.ok(next > 0, `missing: ${line}`);
      }
    });

    test("it runs twice and changes no rows", async () => {
      const all = async () => JSON.stringify([(await admin.query("select * from leads order by phone")).rows, (await admin.query("select * from events order by id")).rows]);
      const before = await all();
      await admin.query(sqlFile("auto-stage.sql"));
      await admin.query(sqlFile("auto-stage.sql"));
      assert.equal(await all(), before);
    });

    test("each stage in turn, with an automatic event after each message", async () => {
      const phone = newPhone();
      let previous_stage = "new";
      for (const to of ["applied", "offer", "deposit_paid", "visa_granted"]) {
        const { event_id } = await say(phone, { stage_claim: to });
        assert.equal(await stage(phone), to);
        const event = (await events(phone)).at(-1);
        assert.deepEqual([event.source, event.type, event.lead_source, event.fields],
          ["crm", "stage_change", null, { stage: to, auto: true, previous_stage, from_event: Number(event_id) }]);
        previous_stage = to;
      }
      assert.equal((await events(phone)).length, 8);
    });

    test("a skipped stage, from a call note", async () => {
      const phone = newPhone();
      await touch({ source: "call", type: "call_note", text: "x", phone, fields: { stage_claim: "deposit_paid" } });
      assert.equal(await stage(phone), "deposit_paid");
      assert.equal((await events(phone)).at(-1).fields.previous_stage, "new");
    });

    test("never backwards, never for the same stage, never for anything unknown", async () => {
      const phone = newPhone();
      await say(phone, { stage_claim: "deposit_paid" });
      for (const stage_claim of ["applied", "offer", "deposit_paid", "new", "enrolled", null, 5]) await say(phone, { stage_claim });
      await touch({ ...WEB, phone, fields: { stage_claim: "visa_granted" } });
      assert.equal(await stage(phone), "deposit_paid");
      assert.equal((await events(phone)).filter(e => e.source === "crm").length, 1);
    });

    test("visa_status counts only when stage_claim is missing", async () => {
      const [a, b, c] = [newPhone(), newPhone(), newPhone()];
      await say(a, { visa_status: "granted" });
      await say(b, { visa_status: "granted", stage_claim: null });
      await say(c, { visa_status: "applied" });
      assert.deepEqual([await stage(a), await stage(b), await stage(c)], ["visa_granted", "new", "new"]);
    });

    test("the questions and 'not yet' move nothing, read by the local reader", async () => {
      const phone = newPhone();
      for (const text of ["how much is the deposit?", "I have not got my visa yet"]) await say(phone, extractFields(text), { text });
      assert.deepEqual([await stage(phone), (await events(phone)).length], ["new", 2]);
    });

    test("a repeated message never moves the stage twice, even after Undo or at the same moment", async () => {
      const phone = newPhone();
      await say(phone, {});
      const again = { request_id: `auto-${phone}` };
      await Promise.all([say(phone, { stage_claim: "offer" }, again), touch({ ...WHATSAPP, phone, fields: { stage_claim: "offer" }, ...again }, n8n)]);
      assert.equal((await events(phone)).length, 3);
      assert.equal((await answer(phone, "undo")).ok, true);
      assert.equal((await say(phone, { stage_claim: "offer" }, again)).duplicate, true);
      assert.deepEqual([await stage(phone), (await events(phone)).length], ["new", 4]);
    });

    test("two messages at once end on the furthest stage", async () => {
      for (let i = 0; i < 10; i++) {
        const phone = newPhone();
        const email = `stage${i}@x.com`;
        await say(phone, {}, { email });
        await Promise.all([say(phone, { stage_claim: "visa_granted" }), touch({ ...WHATSAPP, email, fields: { stage_claim: "applied" } }, n8n)]);
        assert.equal(await stage(phone), "visa_granted");
      }
    });

    test("Confirm keeps the stage, Undo restores it, and both are in the timeline", async () => {
      const phone = newPhone();
      await say(phone, { stage_claim: "applied" });
      await say(phone, { stage_claim: "offer" });
      await answer(phone, "undo");
      assert.equal(await stage(phone), "applied");
      await answer(phone, "confirm");
      assert.equal(await stage(phone), "applied");
      const rows = await events(phone);
      assert.equal(stageClaim(await lead(phone), rows), null);
      assert.deepEqual(rows.filter(e => e.source === "crm").map(stageEventTitle), [
        "Moved from New to Applied, student said so", "Moved from Applied to Offer, student said so",
        "Undid the automatic move, back to Applied", "Confirmed: Applied"]);
    });

    test("if the move cannot be saved, the message is not saved either", async () => {
      await admin.query("alter table events add constraint no_auto check (not (fields ? 'auto' and fields ->> 'stage' = 'offer')) not valid");
      const phone = newPhone();
      assert.equal((await say(phone, { stage_claim: "offer" })).code, "database_error");
      assert.equal(await lead(phone), undefined);
      await admin.query("alter table events drop constraint no_auto");
    });
  });

  describe("supabase/queue.sql", () => {
    const press = async (phone, result, extra = {}, client = page) => {
      const seen_result_id = (await lead(phone)).queue_result_id;
      const payload = { request_id: `q${++requests}`, phone, agent: "Riya", result, seen_result_id, ...extra };
      return (await client.query("select queue_result($1) as r", [payload])).rows[0].r;
    };
    const student = async () => {
      const phone = newPhone();
      const { event_id } = await touch({ ...WHATSAPP, phone, owner: "Kabir" });
      return { phone, seen_event_id: event_id };
    };
    const inMinutes = date => Math.round((new Date(date) - Date.now()) / 60_000);

    test("it runs twice and keeps every lead and result", async () => {
      const old = JSON.stringify((await admin.query("select phone, name, owner, crm_stage from leads order by phone")).rows);
      await admin.query(sqlFile("queue.sql"));
      const { phone, seen_event_id } = await student();
      await press(phone, "connected", { seen_event_id });
      const all = async () => JSON.stringify([(await admin.query("select * from leads order by phone")).rows, (await admin.query("select * from call_results")).rows]);
      const once = await all();
      await admin.query(sqlFile("queue.sql"));
      assert.equal(await all(), once);
      assert.equal(JSON.stringify((await admin.query("select phone, name, owner, crm_stage from leads where phone <> $1 order by phone", [phone])).rows), old);
    });

    test("each result saves its row and its lead update", async () => {
      const cases = [
        ["connected", { note: " Call went well " }, { note: "Call went well" }],
        ["booked", {}, {}],
        ["lost", { reason: "visa" }, { reason: "visa" }],
        ["call_later", { due_at: new Date(Date.now() + 3_600_000).toISOString() }, {}],
        ["no_answer", { retry_minutes: 120 }, {}],
      ];
      for (const [result, extra, saved] of cases) {
        const { phone, seen_event_id } = await student();
        const r = await press(phone, result, { seen_event_id, ...extra });
        assert.equal(r.ok, true, r.error);
        const l = await lead(phone);
        assert.deepEqual([l.queue_status, l.queue_result_id, l.queue_seen_event_id, l.owner, l.crm_stage], [result, String(r.result_id), String(seen_event_id), "Kabir", "new"]);
        const row = (await page.query("select * from call_results where id = $1", [r.result_id])).rows[0];
        assert.deepEqual({ note: row.note, reason: row.reason }, { note: null, reason: null, ...saved });
        assert.equal(l.queue_due_at && inMinutes(l.queue_due_at), { call_later: 60, no_answer: 120 }[result] ?? null);
      }
    });

    test("no answers count up in a row, and a new message or another result starts again", async () => {
      const { phone, seen_event_id } = await student();
      const miss = seen => press(phone, "no_answer", { retry_minutes: 120, seen_event_id: seen });
      for (const n of [1, 2, 3]) assert.equal((await miss(seen_event_id)).no_answers, n);
      const next = (await touch({ ...WHATSAPP, phone })).event_id;
      assert.equal((await miss(next)).no_answers, 1);
      await press(phone, "connected", { seen_event_id: next });
      assert.equal((await miss(next)).no_answers, 1);
    });

    test("take over changes only the owner", async () => {
      const { phone, seen_event_id } = await student();
      await press(phone, "no_answer", { retry_minutes: 120, seen_event_id });
      const before = await lead(phone);
      const r = await press(phone, "take_over", { seen_event_id });
      const now = await lead(phone);
      assert.deepEqual(now, { ...before, owner: "Riya", queue_result_id: String(r.result_id) });
      assert.equal((await page.query("select previous_owner from call_results where id = $1", [r.result_id])).rows[0].previous_owner, "Kabir");
    });

    test("a retry saves nothing new, and two agents at once cannot overwrite each other", async () => {
      const { phone } = await student();
      const same = { request_id: "same-press", seen_result_id: null };
      assert.equal((await press(phone, "connected", same)).duplicate, false);
      assert.equal((await press(phone, "connected", same)).duplicate, true);
      const other = (await student()).phone;
      const both = await Promise.all([press(other, "booked", { seen_result_id: null }), press(other, "no_answer", { retry_minutes: 5, seen_result_id: null }, n8n)]);
      assert.deepEqual(both.map(r => r.code ?? "saved").sort(), ["changed", "saved"]);
      assert.equal(await count("call_results where lead_phone = any($1)", [[phone, other]]), 2);
    });

    test("a refused result changes nothing", async () => {
      const { phone } = await student();
      const before = await lead(phone);
      const refused = [["lost", {}], ["call_later", {}], ["call_later", { due_at: "2020-01-01T00:00:00Z" }], ["call_later", { due_at: "soon" }], ["no_answer", {}], ["other", {}], ["booked", { agent: "" }]];
      const codes = [];
      for (const [result, extra] of refused) codes.push((await press(phone, result, extra)).code);
      assert.deepEqual(codes, ["reason_required", "invalid_time", "invalid_time", "database_error", "invalid_time", "invalid_result", "agent_required"]);
      assert.deepEqual(await lead(phone), before);
      assert.equal(await count("call_results where lead_phone = $1", [phone]), 0);
    });
  });

  describe("supabase/queue2.sql", () => {
    const step = async (phone, action, extra = {}, client = page) => {
      const seen_result_id = (await lead(phone)).queue_result_id;
      const payload = { request_id: `s${++requests}`, phone, agent: "Riya", action, seen_result_id, ...extra };
      return (await client.query("select queue_step($1) as r", [payload])).rows[0].r;
    };
    const student = async () => {
      const phone = newPhone();
      const { event_id } = await touch({ ...WHATSAPP, phone, owner: "Kabir" });
      return { phone, seen_event_id: event_id };
    };
    const inHours = n => new Date(Date.now() + n * 3_600_000).toISOString();
    const minutesLeft = date => date && Math.round((new Date(date) - Date.now()) / 60_000) + 0; // + 0 turns -0 into 0
    const queue = async phone => {
      const l = await lead(phone);
      return [l.queue_status, minutesLeft(l.queue_due_at), l.queue_no_answers, l.owner];
    };

    test("it runs twice, keeps every row, and the old function still works", async () => {
      const all = async () => JSON.stringify([
        (await admin.query("select phone, owner, queue_status, queue_due_at, queue_result_id from leads order by phone")).rows,
        (await admin.query("select id, lead_phone, result, note, due_at from call_results order by id")).rows]);
      const old = await all();
      await admin.query(sqlFile("queue2.sql"));
      await admin.query(sqlFile("queue2.sql"));
      assert.equal(await all(), old);
      const { phone, seen_event_id } = await student();
      const r = (await page.query("select queue_result($1) as r", [{ request_id: "old-page", phone, agent: "Riya", result: "booked", seen_event_id }])).rows[0].r;
      assert.equal(r.ok, true);
      assert.equal((await step(phone, "undo")).code, "nothing_to_undo");
      assert.equal((await step(phone, "move_back", { target_id: r.result_id })).status, null);
    });

    test("each result moves the lead, and undo restores exactly what was there", async () => {
      const moves = [
        ["connected", { note: "ok", due_at: inHours(24) }, ["connected", 1440, 0]],
        ["connected", {}, ["connected", null, 0]],
        ["no_answer", { in_minutes: 120 }, ["no_answer", 120, 1]],
        ["call_later", { due_at: inHours(3) }, ["call_later", 180, 0]],
        ["booked", {}, ["booked", null, 0]],
        ["lost", { reason: "price" }, ["lost", null, 0]],
      ];
      for (const [action, extra, expected] of moves) {
        const { phone, seen_event_id } = await student();
        // Start from a second state, so undo has something to bring back.
        await step(phone, "no_answer", { in_minutes: 60, seen_event_id });
        await step(phone, "call_later", { due_at: inHours(1), seen_event_id });
        const before = await lead(phone);
        const r = await step(phone, action, { seen_event_id, ...extra });
        assert.equal(r.ok, true, r.error);
        assert.deepEqual(await queue(phone), [...expected, "Kabir"]);
        const undone = await step(phone, "undo", { seen_result_id: r.result_id });
        assert.equal(undone.ok, true, undone.error);
        assert.deepEqual(await lead(phone), { ...before, queue_result_id: String(undone.result_id), queue_prev: null });
        assert.equal((await step(phone, "undo")).code, "nothing_to_undo");
        assert.equal(await count("call_results where lead_phone = $1", [phone]), 4, "every step is kept");
      }
    });

    test("change time and call now keep the tab and the tries", async () => {
      const { phone, seen_event_id } = await student();
      await step(phone, "no_answer", { in_minutes: 120, seen_event_id });
      const twice = await step(phone, "no_answer", { in_minutes: 120, seen_event_id });
      assert.equal(twice.no_answers, 2);
      const changed = await step(phone, "change_time", { due_at: inHours(5) });
      assert.deepEqual(await queue(phone), ["no_answer", 300, 2, "Kabir"]);
      await step(phone, "undo", { seen_result_id: changed.result_id });
      assert.deepEqual(await queue(phone), ["no_answer", 120, 2, "Kabir"]);
      await step(phone, "call_now");
      assert.deepEqual(await queue(phone), ["no_answer", 0, 2, "Kabir"]);
      assert.equal((await step(phone, "no_answer", { in_minutes: 120, seen_event_id })).no_answers, 3);
    });

    test("move back clears the result from every tab, and can be undone", async () => {
      for (const [action, extra] of [["connected", {}], ["no_answer", { in_minutes: 120 }], ["call_later", { due_at: inHours(2) }], ["booked", {}], ["lost", { reason: "visa" }]]) {
        const { phone, seen_event_id } = await student();
        const saved = await step(phone, action, { seen_event_id, ...extra });
        const before = await queue(phone);
        const back = await step(phone, "move_back", { target_id: saved.result_id });
        assert.deepEqual(await queue(phone), [null, null, 0, "Kabir"]);
        const row = (await page.query("select result, step, target_id from call_results where id = $1", [back.result_id])).rows[0];
        assert.deepEqual(row, { result: action, step: "move_back", target_id: String(saved.result_id) });
        await step(phone, "undo", { seen_result_id: back.result_id });
        assert.deepEqual(await queue(phone), before);
      }
    });

    test("take over changes the owner, and undo gives the lead back", async () => {
      const { phone } = await student();
      const r = await step(phone, "take_over");
      assert.deepEqual(await queue(phone), [null, null, 0, "Riya"]);
      await step(phone, "undo", { seen_result_id: r.result_id });
      assert.deepEqual(await queue(phone), [null, null, 0, "Kabir"]);
    });

    test("undo is refused once someone else has saved, and two agents cannot overwrite each other", async () => {
      const { phone, seen_event_id } = await student();
      const mine = await step(phone, "booked", { seen_event_id });
      await step(phone, "lost", { reason: "other", agent: "Kabir", seen_event_id });
      assert.equal((await step(phone, "undo", { seen_result_id: mine.result_id })).code, "changed");
      const other = (await student()).phone;
      const both = await Promise.all([step(other, "booked", { seen_result_id: null }), step(other, "connected", { seen_result_id: null }, n8n)]);
      assert.deepEqual(both.map(r => r.code ?? "saved").sort(), ["changed", "saved"]);
    });

    test("a refused step changes nothing, and a retry saves once", async () => {
      const { phone } = await student();
      const before = await lead(phone);
      const refused = [
        ["lost", {}], ["call_later", {}], ["call_later", { due_at: inHours(-1) }], ["connected", { due_at: inHours(-1) }], ["no_answer", {}],
        ["change_time", { due_at: inHours(1) }], ["call_now", {}], ["move_back", {}], ["undo", {}], ["other", {}], ["booked", { agent: "" }], ["call_later", { due_at: "soon" }],
      ];
      const codes = [];
      for (const [action, extra] of refused) codes.push((await step(phone, action, extra)).code);
      assert.deepEqual(codes, ["reason_required", "invalid_time", "invalid_time", "invalid_time", "invalid_time", "wrong_tab", "wrong_tab", "wrong_tab",
        "nothing_to_undo", "invalid_action", "agent_required", "database_error"]);
      assert.deepEqual(await lead(phone), before);
      const same = { request_id: "same-step", seen_result_id: null };
      assert.deepEqual([(await step(phone, "booked", same)).duplicate, (await step(phone, "booked", same)).duplicate], [false, true]);
      assert.equal(await count("call_results where lead_phone = $1", [phone]), 1);
      const late = await step(phone, "call_later", { due_at: inHours(1) });
      assert.equal(late.ok, true);
      assert.equal((await step(phone, "change_time", { due_at: inHours(-1) })).code, "invalid_time");
      assert.equal((await queue(phone))[1], 60);
    });
  });

  // Last, because it clears everything the tests above saved.
  describe("supabase/demo-reset.sql", () => {
    const all = async table => (await page.query(`select * from ${table} order by 1`)).rows;
    const demo = async () => [await all("leads"), (await page.query("select * from events order by created_at, id")).rows,
      (await page.query("select * from call_results order by id desc")).rows];

    test("it leaves exactly the demo data, however often it runs, and keeps the partners", async () => {
      const partners = await all("partners");
      await touch({ ...WHATSAPP, phone: "+919800000001", text: "changed during a demo" });
      for (let run = 0; run < 2; run++) {
        const last = (await admin.query(sqlFile("demo-reset.sql"))).at(-1).rows[0];
        assert.deepEqual(last, { leads: "15", events: "69", bookings: "3" });
        assert.deepEqual(readDemo(...await demo()).summary, EXPECTED);
      }
      assert.deepEqual(await all("partners"), partners);
      assert.equal(await count("intake_raw"), 0);
      assert.equal(await count("leads where (partner_id is not null) <> (lead_source in ('counsellor', 'platform'))"), 0);
      assert.equal(await count("events where created_at > now()"), 0);
      assert.equal(await count("call_results where created_at > now()"), 0);
    });

    test("a new message still finds its demo lead and moves it to To call", async () => {
      const r = await touch({ ...WHATSAPP, phone: "+919800000006" });
      assert.deepEqual([r.lead_phone, r.is_new], ["+919800000006", false]);
      const { summary } = readDemo(...await demo());
      assert.ok(summary.tabs.Riya.to_call.includes("Sneha Kulkarni"));
    });

    test("if anything is off, nothing changes", async () => {
      const before = JSON.stringify(await demo());
      const broken = sqlFile("demo-reset.sql").replace("<> 69", "<> 70");
      await assert.rejects(admin.query(broken), /nothing was changed/);
      await admin.query("rollback");
      assert.equal(JSON.stringify(await demo()), before);
    });
  });
});
