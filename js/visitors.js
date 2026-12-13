// Anonymous StayNear visitors: events with a browser ID (visitor_id) and no lead phone yet.
// The board scores only events that belong to a lead; anonymous ones are only counted.

export const ANON_WINDOW_MS = 30 * 60 * 1000;

const hasPhone = event => typeof event.lead_phone === "string" && event.lead_phone !== "";

// Events that belong to a lead. Anonymous events never reach scoring, rows or the drawer.
export function leadEvents(events) {
  return events.filter(hasPhone);
}

// Distinct browser IDs with anonymous activity in the last 30 minutes.
// A browser ID that appears on any event with a phone has been merged into a lead and is never counted.
export function countAnonymousVisitors(events, now = new Date()) {
  const merged = new Set(events.filter(e => e.visitor_id && hasPhone(e)).map(e => e.visitor_id));
  const since = new Date(now).getTime() - ANON_WINDOW_MS;
  const active = new Set();
  for (const event of events) {
    if (!event.visitor_id || hasPhone(event) || merged.has(event.visitor_id)) continue;
    const at = Date.parse(event.created_at);
    if (Number.isFinite(at) && at >= since) active.add(event.visitor_id);
  }
  return active.size;
}
