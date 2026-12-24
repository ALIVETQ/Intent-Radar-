// Where a lead came from. The allowed values match the check constraints in supabase/part1.sql.
// This is separate from events.source, which is the medium (web, whatsapp, call, crm).

export const SOURCE_NAMES = {
  search: "Search",
  paid: "Paid ad",
  counsellor: "Counsellor",
  platform: "Platform",
  referral: "Referral",
  ambassador: "Ambassador",
  direct: "Direct",
  unknown: "Unknown",
};

// Leads created before Part 1, or read before its SQL has run, count as unknown.
export function sourceOf(lead) {
  return Object.hasOwn(SOURCE_NAMES, lead.lead_source) ? lead.lead_source : "unknown";
}

export function sourceName(source) {
  return SOURCE_NAMES[source] || SOURCE_NAMES.unknown;
}

const partnerName = (id, partners) => partners.find(p => p.id === id)?.name || id;

// The small label under a lead's name, for example "Counsellor · Lantern Study Advisors".
export function sourceLabel(lead, partners = []) {
  const source = sourceOf(lead);
  if (source === "unknown") return "Source unknown";
  return lead.partner_id ? `${sourceName(source)} · ${partnerName(lead.partner_id, partners)}` : sourceName(source);
}

// Rows for the drawer's "Where they came from".
export function originRows(lead, partners = [], identities = []) {
  const contacts = identities.filter(i => i.lead_phone === lead.phone).map(i => i.value);
  const known = contacts.length ? contacts : [lead.phone, lead.email].filter(Boolean);
  return [
    ["First source", sourceName(sourceOf(lead))],
    ["Latest source", lead.latest_source ? sourceName(lead.latest_source) : null],
    ["Partner", lead.partner_id ? partnerName(lead.partner_id, partners) : null],
    ["Referred by", lead.referrer_phone],
    ["Matched contacts", known.join(", ")],
  ].filter(([, value]) => value).map(([label, value]) => ({ key: label, label, value }));
}
