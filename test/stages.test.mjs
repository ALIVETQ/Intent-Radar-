import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { extractFields } from "../js/signal.js";
import { scoreLead } from "../js/scoring.js";
import { queueEntry } from "../js/queue.js";
import { stageClaim, claimAnswer } from "../js/stages.js";

const NOW = new Date("2026-12-26T12:00:00Z");
const ago = minutes => new Date(NOW - minutes * 60_000).toISOString();
const DAY = 1440;

describe("reading a stage from what the student says", () => {
  const cases = {
    applied: ["I applied to UCL last week", "applied for a masters at Leeds", "I've submitted my UCAS application", "Applied to UCL but no offer yet"],
    offer: ["I got my offer from King's College London", "I've been accepted at Brunel", "I have a conditional offer from Leeds",
      "I got my offer, how much is the deposit?", "I have my offer but my visa is pending", "I have an offer from UCL. I paid the deposit for my room."],
    deposit_paid: ["I paid my university deposit", "I've paid the UCL deposit and need a room in London", "Got my offer from UCL and paid the deposit"],
    visa_granted: ["My visa is approved!", "I need to move in within 3 weeks, my visa just got approved.", "I got my visa and need a room"],
    null: ["how much is the deposit?", "I have not got my visa yet", "I haven't got my visa", "I applied for my visa", "I hope to get an offer from UCL",
      "If I get my offer I will book", "My visa was rejected", "After my visa is approved, I will book", "I paid the room deposit", "I paid the deposit",
      "Has my visa been approved?", "I will apply to UCL", "I have a visa appointment tomorrow", "My friend got her visa", "I got an offer on a room", "hi"],
  };
  for (const [stage, texts] of Object.entries(cases)) {
    test(stage === "null" ? "plans, questions, rejections and 'not yet' give null" : stage, () => {
      for (const text of texts) assert.equal(String(extractFields(text).stage_claim), stage, text);
    });
  }
  test("'I have not got my visa yet' is not a granted visa either", () => {
    assert.equal(extractFields("I have not got my visa yet").visa_status, null);
  });
});

const auto = (id, stage, previous_stage, minutes = 5) =>
  ({ id, source: "crm", type: "stage_change", created_at: ago(minutes), fields: { stage, auto: true, previous_stage, from_event: id - 1 } });
const saved = (id, answer, minutes = 1) => ({ id, created_at: ago(minutes), ...answer });

describe("the unconfirmed tag", () => {
  test("shows after an automatic move, worded for the stage", () => {
    assert.equal(stageClaim({ crm_stage: "deposit_paid" }, [auto(2, "deposit_paid", "offer")]).text, "Deposit paid: student said so, not confirmed");
    assert.equal(stageClaim({ crm_stage: "offer" }, []), null);
  });
  test("goes away after Confirm, or when an agent sets the stage", () => {
    const move = auto(2, "offer", "new");
    const claim = stageClaim({ crm_stage: "offer" }, [move]);
    assert.equal(stageClaim({ crm_stage: "offer" }, [move, saved(3, claimAnswer(claim, "confirm"))]), null);
    assert.equal(stageClaim({ crm_stage: "applied" }, [move, saved(3, { source: "crm", type: "stage_change", fields: { stage: "applied" } })]), null);
    assert.equal(stageClaim({ crm_stage: "applied" }, [move]), null);
  });
  test("Undo goes back one stage, and an earlier unconfirmed move shows again", () => {
    const moves = [auto(2, "applied", "new", 9), auto(4, "offer", "applied")];
    const undo = claimAnswer(stageClaim({ crm_stage: "offer" }, moves), "undo");
    assert.deepEqual(undo.fields, { stage: "applied", undo_of: 4 });
    const claim = stageClaim({ crm_stage: "applied" }, [...moves, saved(5, undo)]);
    assert.deepEqual([claim.eventId, claim.previous], [2, "new"]);
  });
  test("two clicks send the same request_id", () => {
    const claim = stageClaim({ crm_stage: "offer" }, [auto(2, "offer", "new")]);
    for (const action of ["confirm", "undo"]) assert.equal(claimAnswer(claim, action).request_id, claimAnswer(claim, action).request_id);
  });
});

describe("the score and the queue", () => {
  const room = { id: 1, source: "whatsapp", type: "message", created_at: ago(5), fields: { asked_housing: true } };
  const website = (crm_stage, events) => scoreLead({ phone: "+919811000000", name: "A", crm_stage, lead_source: "direct", created_at: ago(5) }, events, NOW);

  test("a website lead who asked about a room scores 24, 40, 55 and 63", () => {
    const scores = ["applied", "offer", "deposit_paid", "visa_granted"].map(stage => website(stage, [room, auto(2, stage, "new")]).score);
    assert.deepEqual(scores, [24, 40, 55, 63]);
  });
  test("a stopped lead still scores 0", () => {
    assert.equal(website("visa_granted", [room, { ...room, id: 2, fields: { status: "booked_elsewhere", stage_claim: "visa_granted" } }, auto(3, "visa_granted", "new")]).score, 0);
  });
  test("an automatic move is not activity", () => {
    const old = { ...room, created_at: ago(25 * DAY) };
    const without = website("offer", [old]);
    assert.ok(without.flags.includes("gone quiet"));
    assert.deepEqual(website("offer", [old, auto(2, "offer", "new", 1)]), without);
  });
  test("an automatic move does not restart the call timer", () => {
    const lead = { phone: "+919811000000", name: "A", owner: "Riya", crm_stage: "visa_granted", lead_source: "direct", created_at: ago(20) };
    const message = { ...room, created_at: ago(20) };
    const timer = events => queueEntry({ lead, result: scoreLead(lead, events, NOW) }, events, NOW).timer;
    assert.deepEqual(timer([message, auto(2, "visa_granted", "new", 1)]), timer([message]));
    assert.equal(timer([message]).kind, "overdue");
  });
});
