import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { scoreLead } from "../js/scoring.js";
import { TIMES } from "../js/times.js";
import { buildQueue, durationText, mainReason, newestMessageId, queueEntry, queueStats, resultEvents, timerText, withOutcome } from "../js/queue.js";

const NOW = new Date("2026-12-06T12:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ago = ms => new Date(NOW.getTime() - ms).toISOString();
const later = ms => new Date(NOW.getTime() + ms);

let ids = 0;
const message = (msAgo, fields = {}) => ({ id: ++ids, source: "whatsapp", type: "message", created_at: ago(msAgo), fields });
const URGENT = { asked_housing: true, move_in_days: 7 };
const ASKED = { asked_housing: true };

const person = (extra = {}) => ({ name: "Asha Verma", phone: "+919811000001", owner: "Riya", crm_stage: "new", created_at: ago(90 * 24 * HOUR), ...extra });
const entry = (lead, events, now = NOW) => queueEntry({ lead, result: scoreLead(lead, events, now) }, events, now);
const queueFor = (agent, pairs, now = NOW) => buildQueue(
  pairs.map(([lead, events]) => ({ lead, result: scoreLead(lead, events, now) })),
  new Map(pairs.map(([lead, events]) => [lead.phone, events])), agent, now);
// The lead as supabase/queue.sql leaves it after a result.
const after = (queue_status, events, extra = {}) => person({ queue_status, queue_seen_event_id: newestMessageId(events), queue_no_answers: 0, ...extra });

describe("timer", () => {
  test("a High lead counts down 15 minutes from the latest message", () => {
    const e = entry(person(), [message(3 * HOUR, URGENT), message(5 * MINUTE, URGENT)]);
    assert.equal(e.timer.kind, "countdown");
    assert.equal(timerText(e.timer, NOW), "10:00");
    assert.equal(timerText(e.timer, later(MINUTE + 1000)), "08:59");
  });
  test("then it is overdue, until the message is over 24 hours old", () => {
    assert.equal(timerText(entry(person(), [message(15 * MINUTE, URGENT)]).timer), "Overdue");
    assert.equal(timerText(entry(person(), [message(24 * HOUR, URGENT)]).timer), "Overdue");
    assert.equal(timerText(entry(person(), [message(24 * HOUR + MINUTE, URGENT)]).timer), "Waiting 1 day");
    assert.equal(timerText(entry(person(), [message(75 * HOUR, URGENT)]).timer), "Waiting 3 days");
  });
  test("a call note does not restart it", () => {
    const events = [message(20 * MINUTE, URGENT), { ...message(0), source: "call", type: "call_note" }];
    assert.equal(entry(person(), events).timer.kind, "overdue");
  });
  test("other leads have no countdown, only the days waited", () => {
    assert.equal(entry(person(), [message(HOUR, ASKED)]).timer.kind, "none");
    assert.equal(timerText(entry(person(), [message(30 * HOUR, ASKED)]).timer), "Waiting 1 day");
  });
});

describe("who is in the queue", () => {
  test("High, Medium and fresh enquiries need action; quiet and stopped leads do not", () => {
    assert.ok(entry(person(), [message(HOUR, URGENT)]));
    assert.ok(entry(person({ lead_source: "counsellor" }), [message(HOUR, ASKED)]));
    assert.equal(entry(person(), [message(HOUR, ASKED)]).action.title, "Reply today and ask for their move-in date");
    assert.equal(entry(person(), [message(60 * HOUR, ASKED)]), null);
    assert.equal(entry(person(), [message(HOUR, URGENT), message(MINUTE, { status: "booked_elsewhere" })]), null);
  });
  test("overdue leads also show to the other agent, others do not", () => {
    const overdue = [person(), [message(HOUR, URGENT)]];
    const counting = [person({ phone: "+919811000002" }), [message(MINUTE, URGENT)]];
    assert.deepEqual(queueFor("Riya", [counting, overdue]).map(e => [e.lead.phone, e.mine]), [["+919811000001", true], ["+919811000002", true]]);
    assert.deepEqual(queueFor("Kabir", [counting, overdue]).map(e => [e.lead.phone, e.mine]), [["+919811000001", false]]);
  });
  test("a lead without an owner shows to both agents", () => {
    const pair = [person({ owner: null }), [message(HOUR, ASKED)]];
    for (const agent of ["Riya", "Kabir"]) assert.equal(queueFor(agent, [pair]).length, 1);
  });
  test("most urgent first: overdue, counting down, waiting High, fresh enquiry, the rest", () => {
    const make = (name, events, extra) => [person({ name, phone: `+91981100${name.length}${events[0].id}`, ...extra }), events];
    const pairs = [
      make("medium", [message(50 * HOUR, ASKED)], { lead_source: "counsellor" }),
      make("fresh", [message(HOUR, ASKED)]),
      make("waiting", [message(50 * HOUR, URGENT)]),
      make("soon", [message(5 * MINUTE, URGENT)]),
      make("late", [message(30 * MINUTE, URGENT)]),
      make("later", [message(HOUR, URGENT)]),
    ];
    assert.deepEqual(queueFor("Riya", pairs).map(e => e.lead.name), ["later", "late", "soon", "waiting", "fresh", "medium"]);
  });
  test("the main reason is never a penalty", () => {
    assert.equal(mainReason({ reasons: [{ label: "Bad", points: -40 }, { label: "Good", points: 5 }] }).label, "Good");
  });
});

describe("result buttons", () => {
  const first = message(HOUR, URGENT);
  const again = message(MINUTE, URGENT);

  for (const result of ["connected", "lost"]) {
    test(`${result}: leaves the queue until the student writes again`, () => {
      const lead = after(result, [first]);
      assert.equal(entry(lead, [first]), null);
      assert.equal(entry(lead, [first, again]).timer.kind, "countdown");
    });
  }
  test("booked: stays out even after a new message", () => {
    const lead = after("booked", [first]);
    assert.equal(entry(lead, [first]), null);
    assert.equal(entry(lead, [first, again]), null);
  });
  test("no answer: comes back when it is due, or as soon as the student writes", () => {
    const lead = after("no_answer", [first], { queue_due_at: later(2 * HOUR).toISOString(), queue_no_answers: 1 });
    assert.equal(entry(lead, [first]), null);
    assert.equal(entry(lead, [first], later(2 * HOUR - 1000)), null);
    const back = entry(lead, [first], later(2 * HOUR));
    assert.deepEqual([back.timer.kind, back.action.title], ["countdown", "Call again"]);
    assert.equal(entry(lead, [first], later(2 * HOUR + 15 * MINUTE)).timer.kind, "overdue");
    assert.equal(entry(lead, [first, again]).callback, null);
  });
  test("three no answers in a row suggest a WhatsApp message, until the student writes", () => {
    const lead = after("no_answer", [first], { queue_due_at: ago(0), queue_no_answers: TIMES.noAnswerLimit });
    assert.equal(entry(lead, [first]).action.title, "Send a WhatsApp message instead");
    assert.equal(entry(lead, [first, again]).action.title, "Call within 15 minutes");
  });
  test("call later: comes back at the chosen time, whatever the bucket is by then", () => {
    const old = message(60 * HOUR, ASKED);
    const lead = after("call_later", [old], { queue_due_at: later(HOUR).toISOString() });
    assert.equal(entry(lead, [old]), null);
    assert.equal(entry(lead, [old], later(HOUR)).action.title, "Call now, as planned");
  });
  test("a planned call is dropped when the student says they booked elsewhere", () => {
    const lead = after("call_later", [first], { queue_due_at: ago(0) });
    assert.equal(entry(lead, [first, message(MINUTE, { status: "booked_elsewhere" })]), null);
  });
  test("results do not change the score", () => {
    const plain = scoreLead(person(), [first], NOW);
    for (const status of ["connected", "no_answer", "call_later", "booked", "lost"]) {
      assert.deepEqual(scoreLead(after(status, [first]), [first], NOW), plain);
    }
  });
  test("Booked and Lost are tagged until the student writes again, with the same score and bucket", () => {
    const shown = (status, events) => {
      const lead = after(status, [first]);
      const plain = scoreLead(lead, events, NOW);
      const tagged = withOutcome(lead, plain, events);
      assert.deepEqual([tagged.score, tagged.bucket, tagged.breakdown], [plain.score, plain.bucket, plain.breakdown]);
      return [tagged.outcome, tagged.nextAction.title];
    };
    assert.deepEqual(shown("booked", [first]), ["Booked", "Booked, no call needed"]);
    assert.deepEqual(shown("lost", [first]), ["Lost", "Call within 15 minutes"]);
    for (const status of ["booked", "lost"]) assert.deepEqual(shown(status, [first, again]), [undefined, "Call within 15 minutes"]);
    for (const status of ["connected", "no_answer", "call_later", null]) assert.equal(shown(status, [first])[0], undefined);
  });
  test("every result has a timeline entry", () => {
    const row = (result, extra) => ({ id: ++ids, lead_phone: "+1", agent: "Riya", result, created_at: ago(0), ...extra });
    const titles = resultEvents([
      row("connected", { note: "Likes en-suite" }), row("no_answer", { due_at: ago(0) }), row("call_later", { due_at: ago(0) }),
      row("booked"), row("lost", { reason: "booked_elsewhere" }), row("take_over", { previous_owner: "Kabir" }),
      { ...row("booked"), lead_phone: "+2" },
    ], "+1");
    assert.equal(titles.length, 6);
    assert.equal(titles[0].text, "Likes en-suite · By Riya");
    assert.match(titles[2].title, /^Call later: 6 Dec/);
    assert.deepEqual([titles[4].title, titles[5].title], ["Lost: booked elsewhere", "Riya took over from Kabir"]);
  });
});

describe("results strip", () => {
  test("averages the first call per lead and counts overdue and booked", () => {
    const m1 = message(3 * HOUR, URGENT);
    const m2 = message(2 * HOUR, URGENT);
    const m3 = message(HOUR, URGENT);
    const pairs = [
      [after("booked", [m1], { phone: "+1", lead_source: "referral" }), [m1]],
      [after("connected", [m2], { phone: "+2" }), [m2]],
      [person({ phone: "+3" }), [m3]],
    ];
    const items = pairs.map(([lead, events]) => ({ lead, result: scoreLead(lead, events, NOW) }));
    const row = (id, lead_phone, result, message, minutes) =>
      ({ id, lead_phone, result, seen_event_id: message.id, created_at: new Date(Date.parse(message.created_at) + minutes * MINUTE).toISOString() });
    const results = [row(4, "+1", "booked", m1, 90), row(3, "+2", "connected", m2, 30), row(2, "+1", "no_answer", m1, 10), row(1, "+2", "call_later", m2, 1)];
    const stats = queueStats(items, new Map(pairs.map(([l, e]) => [l.phone, e])), results, NOW);
    assert.deepEqual(stats, { averageFirstCallMs: 20 * MINUTE, overdue: 1, booked: 1, bookedBySource: [["referral", 1]] });
  });
  test("durations read plainly", () => {
    assert.deepEqual([null, 1000, 12 * MINUTE, 60 * MINUTE, 80 * MINUTE, 36 * HOUR].map(durationText),
      ["No calls yet", "Under 1 min", "12 min", "1h", "1h 20m", "1.5 days"]);
  });
});
