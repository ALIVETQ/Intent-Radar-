import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../js/config.js";
import { EXPECTED, readDemo } from "../supabase/demo-expected.js";

async function get(path) {
  const res = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: CONFIG.SUPABASE_KEY },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw Object.assign(new Error(`Supabase returned ${res.status} for ${path}`), { http: true });
  return res.json();
}

// Only reads. It passes after supabase/demo-reset.sql, until someone changes the data.
test("the live data matches a fresh demo reset", async t => {
  let rows;
  try {
    rows = await Promise.all([get("leads?select=*"), get("events?select=*&order=created_at.asc,id.asc"), get("call_results?select=*&order=id.desc")]);
  } catch (err) {
    if (err.http) throw err;
    t.skip(`Supabase not reachable (${err.message})`);
    return;
  }

  assert.deepEqual(rows[0].map(l => l.name).sort(), Object.keys(EXPECTED.leads).sort(), "Run supabase/demo-reset.sql first");
  const { items, summary } = readDemo(...rows);
  assert.deepEqual(summary, EXPECTED);

  for (const { lead, result } of items) {
    const sum = result.breakdown.reduce((total, l) => total + l.points, 0);
    assert.ok(Math.abs(sum - result.rawTotal) < 0.2, `${lead.name} breakdown adds to ${sum}, raw total ${result.rawTotal}`);
  }

  const byName = Object.fromEntries(items.map(i => [i.lead.name, i.result]));
  assert.equal(byName["Arjun Kapoor"].nextAction.title, "One last re-engagement");
  assert.ok(byName["Arjun Kapoor"].flags.includes("gone quiet"));
  assert.ok(byName["Tanvi Shah"].flags.includes("stopped / booked elsewhere"));
  assert.ok(byName["Simran Gill"].flags.includes("stopped / booked elsewhere"));
});
