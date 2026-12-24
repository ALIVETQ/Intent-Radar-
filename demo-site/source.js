// How this visitor arrived: a partner link, a referral, an ad, a search engine, or directly.
// Before consent the arrival is kept in memory only; accepting saves it, declining removes it.

export const SOURCE_KEY = "staynear_source";

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
const PAID = new Set(["cpc", "paid"]);
// The name plus a country or .com ending (google.com, google.co.uk), so google.example.net does not count.
const SEARCH_ENGINES = /(^|\.)((google|yahoo|yandex)\.[a-z]{2,3}(\.[a-z]{2})?|bing\.com|duckduckgo\.com|ecosia\.org|baidu\.com)$/i;
const MAX_UTM = 100;

// In a URL an unescaped "+" arrives as a space, so ?ref=+9198… and ?ref=9198… both work.
function referrerPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15 ? `+${digits}` : null;
}

function fromSearchEngine(referrer) {
  try { return SEARCH_ENGINES.test(new URL(referrer).hostname); } catch { return false; }
}

export function partnerParam(search) {
  return (new URLSearchParams(search).get("partner") || "").trim().toLowerCase() || null;
}

// partner is the matching row from the partners table, or null when the ID is not known.
export function detectTouch({ search = "", referrer = "", partner = null } = {}) {
  const params = new URLSearchParams(search);
  const utm = {};
  for (const key of UTM_KEYS) {
    const value = (params.get(key) || "").trim();
    if (value) utm[key] = value.slice(0, MAX_UTM);
  }
  const ref = referrerPhone(params.get("ref"));

  let lead_source = "direct";
  if (partner) lead_source = partner.type;
  else if (ref) lead_source = "referral";
  else if (PAID.has((utm.utm_medium || "").toLowerCase())) lead_source = "paid";
  else if (fromSearchEngine(referrer)) lead_source = "search";

  return {
    lead_source,
    partner_id: partner ? partner.id : null,
    partner_name: partner ? partner.name : null,
    referrer_phone: ref,
    utm: Object.keys(utm).length ? utm : null,
  };
}

// The part of a touch that goes to intake_touch. Nothing is sent without a touch.
export function touchPayload(touch) {
  if (!touch) return {};
  const { lead_source, partner_id, referrer_phone, utm } = touch;
  return { lead_source, partner_id, referrer_phone, utm };
}

// Adds this page's partner, ref and utm values to a link, so they survive a click before the visitor has chosen.
export function carryParams(href, search) {
  const url = new URL(href);
  for (const [key, value] of new URLSearchParams(search)) {
    if ((key === "partner" || key === "ref" || UTM_KEYS.includes(key)) && !url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return url.href;
}

export function createSourceStore(storage) {
  let memory = null;   // { first, latest }

  function read() {
    try {
      const saved = JSON.parse(storage.getItem(SOURCE_KEY));
      return saved && saved.first && saved.latest ? saved : null;
    } catch {
      return null;
    }
  }

  // The first touch never changes. A plain direct visit does not replace a more useful latest touch.
  function arrive(touch) {
    const known = memory || read();
    if (!known) memory = { first: touch, latest: touch };
    else memory = { first: known.first, latest: touch.lead_source === "direct" ? known.latest : touch };
  }

  function save() {
    if (!memory) return;
    try { storage.setItem(SOURCE_KEY, JSON.stringify(memory)); } catch { /* blocked storage: memory still works */ }
  }

  function clearSaved() {
    try { storage.removeItem(SOURCE_KEY); } catch { /* ignore */ }
  }

  // For the next person on this device: only how this page was opened counts.
  function restart(touch) {
    clearSaved();
    memory = touch ? { first: touch, latest: touch } : null;
  }

  return { arrive, save, clearSaved, restart, first: () => memory && memory.first, latest: () => memory && memory.latest };
}
