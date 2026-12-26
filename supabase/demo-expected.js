// What the board and the queue show right after supabase/demo-reset.sql. Used by the tests only.
import { scoreLead } from "../js/scoring.js";
import { TABS, buildTabs, queueStats } from "../js/queue.js";

export const EXPECTED = {
  leads: {
    "Aarav Nair":      [100, "High"],
    "Priya Deshmukh":  [100, "High"],
    "Vikram Singh":    [100, "High"],
    "Zoya Khan":       [100, "High"],
    "Karan Malhotra":  [93,  "High"],
    "Meera Joshi":     [65,  "Medium"],
    "Ishita Banerjee": [60,  "Medium"],
    "Sneha Kulkarni":  [51,  "Medium"],
    "Ananya Rao":      [42,  "Medium"],
    "Dev Patel":       [31,  "Potential"],
    "Neha Reddy":      [31,  "Potential"],
    "Rahul Mehta":     [6,   "Low"],
    "Arjun Kapoor":    [5,   "Low"],
    "Tanvi Shah":      [0,   "Low"],
    "Simran Gill":     [0,   "Low"],
  },
  buckets: { High: 5, Medium: 4, Potential: 2, Low: 4 },
  sources: { counsellor: 4, platform: 2, referral: 2, direct: 4, search: 2, paid: 1 },
  tabs: {
    Riya:  { to_call: ["Aarav Nair", "Arjun Kapoor", "Ishita Banerjee", "Rahul Mehta"], connected: ["Sneha Kulkarni"], no_answer: [], call_later: [], booked: ["Karan Malhotra", "Zoya Khan"], lost: [] },
    Kabir: { to_call: ["Dev Patel", "Neha Reddy", "Simran Gill", "Vikram Singh"], connected: [], no_answer: ["Ananya Rao"], call_later: ["Meera Joshi"], booked: ["Priya Deshmukh"], lost: ["Tanvi Shah"] },
  },
  stats: { averageFirstCallMs: 11 * 60_000, overdue: 0, booked: 3, bookedBySource: [["counsellor", 2], ["referral", 1]] },
};

const tally = values => values.reduce((all, v) => ({ ...all, [v]: (all[v] || 0) + 1 }), {});

// The same shape as EXPECTED, worked out from the rows. Ages are counted from the reset, so the day it runs does not matter.
export function readDemo(leads, events, results) {
  const now = new Date(leads[0].created_at);
  const byPhone = new Map(leads.map(l => [l.phone, events.filter(e => e.lead_phone === l.phone)]));
  const items = leads.map(lead => ({ lead, result: scoreLead(lead, byPhone.get(lead.phone), now) }));
  const tabs = agent => {
    const all = buildTabs(items, byPhone, results, agent, now);
    return Object.fromEntries(Object.keys(TABS).map(id => [id, all[id].map(e => e.lead.name).sort()]));
  };
  return {
    items,
    summary: {
      leads: Object.fromEntries(items.map(({ lead, result }) => [lead.name, [result.score, result.bucket]])),
      buckets: tally(items.map(i => i.result.bucket)),
      sources: tally(leads.map(l => l.lead_source)),
      tabs: { Riya: tabs("Riya"), Kabir: tabs("Kabir") },
      stats: queueStats(items, byPhone, results, now),
    },
  };
}
