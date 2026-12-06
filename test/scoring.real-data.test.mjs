import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../js/config.js";
import { scoreLead } from "../js/scoring.js";

// ARCHITECTURE.md section 8. Buckets must match exactly; scores drift a few points as the seed ages.
const EXPECTED = {
  "Aarav Nair":      [100, "High"],
  "Priya Deshmukh":  [95,  "High"],
  "Vikram Singh":    [80,  "High"],
  "Zoya Khan":       [77,  "High"],
  "Karan Malhotra":  [68,  "Medium"],
  "Meera Joshi":     [60,  "Medium"],
  "Sneha Kulkarni":  [41,  "Medium"],
  "Ananya Rao":      [32,  "Potential"],
  "Dev Patel":       [21,  "Potential"],
  "Ishita Banerjee": [20,  "Potential"],
  "Neha Reddy":      [21,  "Potential"],
  "Arjun Kapoor":    [5,   "Low"],
  "Tanvi Shah":      [0,   "Low"],
  "Rahul Mehta":     [0,   "Low"],
  "Simran Gill":     [0,   "Low"],
};

async function get(path) {
  const res = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: CONFIG.SUPABASE_KEY },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw Object.assign(new Error(`Supabase returned ${res.status} for ${path}`), { http: true });
  return res.json();
}

test("real Supabase data reproduces the section 8 buckets", async t => {
  let leads, events;
  try {
    [leads, events] = await Promise.all([get("leads?select=*"), get("events?select=*&order=created_at.asc")]);
  } catch (err) {
    if (err.http) throw err;
    t.skip(`Supabase not reachable (${err.message})`);
    return;
  }

  const now = new Date();
  const results = leads.map(lead => ({
    lead,
    result: scoreLead(lead, events.filter(e => e.lead_phone === lead.phone), now),
  }));

  t.diagnostic("lead              stage          score  expected  bucket     expected");
  for (const { lead, result } of results) {
    const [score, bucket] = EXPECTED[lead.name] ?? ["?", "?"];
    t.diagnostic(
      `${lead.name.padEnd(17)} ${String(lead.crm_stage).padEnd(14)} ${String(result.score).padStart(5)}  ${String(score).padStart(8)}  ${result.bucket.padEnd(9)}  ${bucket}`,
    );
  }

  assert.deepEqual(results.map(r => r.lead.name).sort(), Object.keys(EXPECTED).sort());
  for (const { lead, result } of results) {
    assert.equal(result.bucket, EXPECTED[lead.name][1], `${lead.name} bucket`);
  }

  const counts = { High: 0, Medium: 0, Potential: 0, Low: 0 };
  for (const { result } of results) counts[result.bucket] += 1;
  assert.deepEqual(counts, { High: 4, Medium: 3, Potential: 4, Low: 4 });

  for (const { lead, result } of results) {
    const sum = result.breakdown.reduce((t, l) => t + l.points, 0);
    assert.ok(Math.abs(sum - result.rawTotal) < 0.2, `${lead.name} breakdown adds to ${sum}, raw total ${result.rawTotal}`);
  }

  const byName = Object.fromEntries(results.map(r => [r.lead.name, r.result]));
  assert.equal(byName["Arjun Kapoor"].nextAction.title, "One last re-engagement");
  assert.ok(byName["Arjun Kapoor"].flags.includes("gone quiet"));
  assert.ok(byName["Tanvi Shah"].flags.includes("stopped / booked elsewhere"));
  assert.ok(byName["Simran Gill"].flags.includes("stopped / booked elsewhere"));
});
