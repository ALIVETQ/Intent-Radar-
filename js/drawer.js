import {
  REDUCED, el, setText, tween, relativeTime, formatPoints, subLine,
  createTicks, litTicks, setTicks, lightTicks, copyText,
} from "./ui.js";
import { originRows } from "./sources.js";
import { STAGES, STAGE_NAMES, stageEventTitle } from "./stages.js";

const PHASES = {
  new: "Browsing", applied: "Browsing",
  offer: "Committing", deposit_paid: "Committing",
  visa_granted: "Scrambling",
};
const SOURCE_LABELS = { web: "Web", call: "Call", whatsapp: "WhatsApp", crm: "CRM", result: "Call" };
const EVENT_TITLES = {
  listing_view: "Viewed a listing",
  room_saved: "Saved a room",
  price_view: "Viewed prices",
  enquiry_started: "Started an enquiry",
  message: "WhatsApp message",
  call_note: "Call note",
};
const FIELD_ORDER = [
  ["asked_housing", "Asked about housing"],
  ["move_in_days", "Move-in"],
  ["university", "University"],
  ["city", "City"],
  ["budget_gbp", "Budget"],
  ["parent", "Parent involved"],
  ["objection", "Objection"],
  ["status", "Status"],
  ["intake", "Intake"],
  ["visa_status", "Visa"],
  ["stage_claim", "Stage stated"],
];
const STATUS_NAMES = { active: "Active", booked_elsewhere: "Booked elsewhere", not_interested: "Not interested" };
const DAY_MS = 86_400_000;
const CLOSE_MS = 220;
const COPIED_MS = 1500;
const LINE_DRAW_MS = 500;
const SCORE_MS = 600;
const BAR_MS = 400;
const BAR_STAGGER_MS = 30;
const NODE_POP_MS = 240;

const $ = id => document.getElementById(id);
const capitalise = text => text.charAt(0).toUpperCase() + text.slice(1);
const pounds = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const stamp = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

function formatField(key, value) {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (key === "move_in_days") return value <= 0 ? "Now" : `Within ${value} ${value === 1 ? "day" : "days"}`;
  if (key === "budget_gbp") return `£${pounds.format(value)}/mo`;
  if (key === "stage_claim") return STAGE_NAMES[value] || String(value);
  if (key === "status") return STATUS_NAMES[value] || capitalise(String(value));
  return capitalise(String(value));
}

// The demo site marks its enquiries. They are stored and scored as WhatsApp messages, but shown as web.
const isWebEnquiry = event => String(event.request_id || "").startsWith("web-enquiry-");

function eventTitle(event) {
  if (event.title) return event.title;
  if (isWebEnquiry(event)) return "Website enquiry";
  if (event.source === "crm") return stageEventTitle(event);
  return EVENT_TITLES[event.type] || capitalise(String(event.type || "Event").replace(/_/g, " "));
}

function latestMessage(events) {
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].source === "whatsapp" || events[i].source === "call") return events[i];
  }
  return null;
}

function keyed(list, items, keyOf, create, update) {
  const existing = new Map([...list.children].map(node => [node.dataset.key, node]));
  const added = [];
  items.forEach((item, index) => {
    const key = keyOf(item);
    let node = existing.get(key);
    if (node) existing.delete(key);
    else { node = create(item); node.dataset.key = key; added.push(node); }
    update(node, item, index);
    if (list.children[index] !== node) list.insertBefore(node, list.children[index] || null);
  });
  existing.forEach(node => node.remove());
  return added;
}

export function createDrawer({ onClose, onStage, onClaim }) {
  const drawer = $("drawer");
  const scrim = $("scrim");
  const refs = {
    name: $("d-name"), sub: $("d-sub"), phone: $("d-phone"), owner: $("d-owner"),
    bucket: $("d-bucket"), score: $("d-score"),
    actionTitle: $("d-action-title"), actionDetail: $("d-action-detail"), message: $("d-message"),
    copy: $("d-copy"), copyLabel: $("d-copy-label"),
    phase: $("d-phase"), rail: $("d-rail"), stageNote: $("d-stage-note"),
    claim: $("d-claim"), claimText: $("d-claim-text"), confirm: $("d-claim-confirm"), undo: $("d-claim-undo"),
    breakdown: $("d-breakdown"), total: $("d-total"), totalNote: $("d-total-note"),
    fieldsSource: $("d-fields-source"), fields: $("d-fields"),
    timeline: $("d-timeline"),
    origin: $("d-origin"), outcome: $("d-outcome"), review: $("d-review"), reviewReason: $("d-review-reason"),
  };
  const { wrap: tickWrap, ticks } = createTicks();
  $("d-ticks").append(tickWrap);

  const steps = STAGES.map(stage => {
    const li = el("li");
    const button = el("button", "stage-step");
    button.type = "button";
    button.dataset.stage = stage;
    button.append(el("span", "stage-marker"), el("span", null, STAGE_NAMES[stage]));
    button.addEventListener("click", () => {
      if (state.key && button.getAttribute("aria-current") !== "step") onStage(state.key, stage);
    });
    li.append(button);
    refs.rail.append(li);
    return button;
  });

  const state = { key: null, claim: null, lit: 0, message: null, closeTimer: null, copyTimer: null, growTimer: null, drawTimer: null };

  function patch({ lead, result, claim, partners, identities, results }, events, now, opening) {
    if (drawer.dataset.bucket !== result.bucket) drawer.dataset.bucket = result.bucket;

    setText(refs.name, lead.name || lead.phone);
    setText(refs.sub, [subLine(lead), lead.intake].filter(Boolean).join(" · "));
    setText(refs.phone, lead.phone);
    setText(refs.owner, lead.owner ? `Owner: ${lead.owner}` : "No owner");
    setText(refs.bucket, result.bucket);

    if (opening) {
      refs.score.dataset.v = 0;
      if (REDUCED) refs.score.textContent = result.score;
      else { refs.score.textContent = 0; tween(refs.score, result.score, SCORE_MS); }
    } else if (Number(refs.score.dataset.v) !== result.score) {
      tween(refs.score, result.score, SCORE_MS);
    }

    const lit = litTicks(result.score);
    if (opening) {
      setTicks(ticks, 0);
      void tickWrap.offsetWidth;
      lightTicks(tickWrap, ticks, lit);
    } else if (state.lit !== lit) {
      setTicks(ticks, lit);
    }
    state.lit = lit;

    const action = result.nextAction;
    setText(refs.actionTitle, action.title);
    setText(refs.actionDetail, action.detail);
    state.message = action.suggestedMessage;
    setText(refs.message, action.suggestedMessage || "");
    if (refs.copy.hidden === Boolean(action.suggestedMessage)) refs.copy.hidden = !action.suggestedMessage;

    const current = STAGES.indexOf(result.stage);
    setText(refs.phase, `${PHASES[result.stage]} · ×${result.multiplier}`);
    steps.forEach((button, i) => {
      const reached = i <= current;
      if (button.classList.contains("is-reached") !== reached) button.classList.toggle("is-reached", reached);
      const isCurrent = i === current;
      if ((button.getAttribute("aria-current") === "step") !== isCurrent) {
        if (isCurrent) button.setAttribute("aria-current", "step"); else button.removeAttribute("aria-current");
      }
      const label = isCurrent ? `${STAGE_NAMES[STAGES[i]]}, current stage` : `Move to ${STAGE_NAMES[STAGES[i]]}`;
      if (button.getAttribute("aria-label") !== label) button.setAttribute("aria-label", label);
    });

    state.claim = claim;
    if (claim) setText(refs.claimText, claim.text);
    refs.claim.hidden = !claim;

    setText(refs.outcome, result.outcome || "");
    refs.outcome.hidden = !result.outcome;
    refs.review.hidden = !lead.needs_review;
    setText(refs.reviewReason, lead.review_reason || "No reason was recorded.");
    patchList(refs.origin, originRows(lead, partners, identities));
    patchBreakdown(result, opening);
    patchFields(events, now);
    patchTimeline([...events, ...results], now, opening);
  }

  function patchBreakdown(result, opening) {
    const lines = result.breakdown;
    const largest = Math.max(1, ...lines.map(l => Math.abs(l.points)));
    keyed(refs.breakdown, lines, l => l.key,
      () => {
        const li = el("li", "breakdown-line");
        const bar = el("span", "bar");
        bar.setAttribute("aria-hidden", "true");
        li.append(el("span", "breakdown-label"), el("span", "points num"), bar);
        return li;
      },
      (li, line, index) => {
        const [label, points, bar] = li.children;
        setText(label, line.label);
        setText(points, formatPoints(line.points));
        const negative = line.points < 0;
        if (points.classList.contains("is-negative") !== negative) {
          points.classList.toggle("is-negative", negative);
          bar.classList.toggle("is-negative", negative);
        }
        points.classList.toggle("is-zero", line.points === 0);
        const width = String(Math.abs(line.points) / largest);
        if (bar.style.getPropertyValue("--w") !== width) bar.style.setProperty("--w", width);
        if (bar.style.getPropertyValue("--i") !== String(index)) bar.style.setProperty("--i", index);
      });

    if (opening && !REDUCED) {
      refs.breakdown.classList.remove("is-growing");
      void refs.breakdown.offsetWidth;
      refs.breakdown.classList.add("is-growing");
      clearTimeout(state.growTimer);
      state.growTimer = setTimeout(() => refs.breakdown.classList.remove("is-growing"), BAR_MS + lines.length * BAR_STAGGER_MS);
    }

    setText(refs.total, String(result.score));
    const notes = [];
    const override = lines.find(l => l.kind === "override");
    if (override) notes.push(`Raw total ${Math.round(result.rawTotal)}, set to 0 because they booked elsewhere or are not interested.`);
    else if (Math.round(result.rawTotal) !== result.score) notes.push(`Raw total ${Math.round(result.rawTotal)}, held to the 0 to 100 range.`);
    const penalty = lines.find(l => l.kind === "penalty");
    if (penalty) notes.push(`Includes ${formatPoints(penalty.points)} for no activity in 21 or more days.`);
    const note = notes.join(" ");
    setText(refs.totalNote, note);
    if (refs.totalNote.hidden === Boolean(note)) refs.totalNote.hidden = !note;
  }

  function patchFields(events, now) {
    const latest = latestMessage(events);
    if (!latest) {
      setText(refs.fieldsSource, "No message or call note yet.");
      if (refs.fields.children.length) refs.fields.replaceChildren();
      return;
    }
    const kind = isWebEnquiry(latest) ? "website enquiry" : latest.source === "call" ? "call note" : "WhatsApp message";
    setText(refs.fieldsSource, `From the latest ${kind}, ${relativeTime(latest.created_at, now).toLowerCase()}.`);
    const fields = latest.fields || {};
    const rows = FIELD_ORDER
      .filter(([key]) => fields[key] !== null && fields[key] !== undefined && fields[key] !== "")
      .map(([key, label]) => ({ key, label, value: formatField(key, fields[key]) }));
    patchList(refs.fields, rows);
  }

  // Updates a dl in place, so polling never flashes it.
  function patchList(list, rows) {
    const existing = new Map();
    for (let i = 0; i < list.children.length; i += 2) {
      existing.set(list.children[i].dataset.key, [list.children[i], list.children[i + 1]]);
    }
    rows.forEach((row, index) => {
      let pair = existing.get(row.key);
      if (pair) existing.delete(row.key);
      else {
        pair = [el("dt", "label", row.label), el("dd")];
        pair[0].dataset.key = row.key;
      }
      setText(pair[1], row.value);
      const at = list.children[index * 2];
      if (at !== pair[0]) {
        list.insertBefore(pair[0], at || null);
        list.insertBefore(pair[1], pair[0].nextSibling);
      }
    });
    existing.forEach(([dt, dd]) => { dt.remove(); dd.remove(); });
  }

  function patchTimeline(events, now, opening) {
    const newestFirst = [...events].sort((a, b) => new Date(b.created_at) - new Date(a.created_at) || Number(b.id) - Number(a.id) || 0);
    const added = keyed(refs.timeline, newestFirst, e => String(e.id),
      () => {
        const li = el("li", "event");
        const time = el("span", "event-time num");
        const body = el("div");
        body.append(el("span", "event-title"), el("span", "event-text"));
        li.append(el("span", "label"), body, time);
        return li;
      },
      (li, event) => {
        const [source, body, time] = li.children;
        setText(source, isWebEnquiry(event) ? SOURCE_LABELS.web : SOURCE_LABELS[event.source] || event.source);
        const title = eventTitle(event);
        setText(body.children[0], title);
        const text = event.source === "crm" || !event.text || event.text === title ? "" : event.text;
        setText(body.children[1], text);
        setText(time, relativeTime(event.created_at, now));
        const absolute = stamp.format(new Date(event.created_at));
        if (time.title !== absolute) time.title = absolute;
        const recent = now - new Date(event.created_at) < DAY_MS;
        if (li.classList.contains("is-recent") !== recent) li.classList.toggle("is-recent", recent);
      });

    if (opening) {
      if (REDUCED) return;
      const height = refs.timeline.offsetHeight || 1;
      for (const li of refs.timeline.children) li.style.setProperty("--at", `${Math.round(li.offsetTop / height * LINE_DRAW_MS)}ms`);
      refs.timeline.classList.remove("is-drawing");
      void refs.timeline.offsetWidth;
      refs.timeline.classList.add("is-drawing");
      clearTimeout(state.drawTimer);
      state.drawTimer = setTimeout(() => refs.timeline.classList.remove("is-drawing"), LINE_DRAW_MS + NODE_POP_MS);
    } else {
      for (const li of added) {
        li.classList.add("is-new");
        li.addEventListener("animationend", () => li.classList.remove("is-new"), { once: true });
      }
    }
  }

  function playEntrance() {
    if (REDUCED) return;
    drawer.querySelectorAll(".d-section").forEach((section, i) => {
      section.style.setProperty("--i", i);
      section.classList.remove("is-entering");
      void section.offsetWidth;
      section.classList.add("is-entering");
      section.addEventListener("animationend", function done(e) {
        if (e.target !== section) return;
        section.classList.remove("is-entering");
        section.removeEventListener("animationend", done);
      });
    });
  }

  function open(key, item, events, now) {
    clearTimeout(state.closeTimer);
    const wasOpen = state.key !== null;
    state.key = key;
    resetCopy();
    showStageNote("");
    refs.breakdown.replaceChildren();
    refs.timeline.replaceChildren();
    refs.fields.replaceChildren();
    drawer.scrollTop = 0;
    drawer.hidden = false;
    scrim.hidden = false;
    patch(item, events, now, true);
    if (!wasOpen) {
      void drawer.offsetWidth;
      drawer.classList.add("is-open");
      scrim.classList.add("is-open");
    }
    playEntrance();
    $("d-close").focus({ preventScroll: true });
  }

  function update(item, events, now) {
    if (state.key) patch(item, events, now, false);
  }

  function close() {
    if (!state.key) return;
    state.key = null;
    drawer.classList.remove("is-open");
    scrim.classList.remove("is-open");
    state.closeTimer = setTimeout(() => { drawer.hidden = true; scrim.hidden = true; }, REDUCED ? 120 : CLOSE_MS);
  }

  function resetCopy() {
    clearTimeout(state.copyTimer);
    refs.copy.classList.remove("is-copied");
    setText(refs.copyLabel, "Copy message");
  }

  function showStageNote(text) {
    setText(refs.stageNote, text);
    if (refs.stageNote.hidden === Boolean(text)) refs.stageNote.hidden = !text;
  }

  function setStageBusy(busy) {
    [...steps, refs.confirm, refs.undo].forEach(button => { button.disabled = busy; });
  }

  // Saving disables the buttons, which drops focus: put it back, or on the current stage once they are gone.
  async function answerClaim(action) {
    if (!state.claim) return;
    const { key } = state;
    await onClaim(key, state.claim, action);
    if (state.key !== key) return;
    const next = refs.claim.hidden ? refs.rail.querySelector("[aria-current]") : refs[action];
    next?.focus({ preventScroll: true });
  }
  refs.confirm.addEventListener("click", () => answerClaim("confirm"));
  refs.undo.addEventListener("click", () => answerClaim("undo"));

  refs.copy.addEventListener("click", async () => {
    if (!state.message) return;
    resetCopy();
    const copied = await copyText(state.message, refs.message);
    refs.copy.classList.toggle("is-copied", copied);
    setText(refs.copyLabel, copied ? "Copied" : "Press Ctrl+C to copy");
    state.copyTimer = setTimeout(resetCopy, COPIED_MS);
  });

  $("d-close").addEventListener("click", () => onClose());
  scrim.addEventListener("click", () => onClose());
  drawer.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
    if (e.key !== "Tab") return;
    const focusable = [...drawer.querySelectorAll("button, [href], [tabindex]:not([tabindex='-1'])")]
      .filter(node => !node.disabled && !node.hidden && node.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  return {
    open, update, close, showStageNote, setStageBusy,
    get key() { return state.key; },
  };
}
