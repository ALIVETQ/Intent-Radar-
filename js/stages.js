// The CRM stages in order, and stages moved automatically because the student said so. Pure functions, no page access.
export const STAGE_NAMES = {
  new: "New",
  applied: "Applied",
  offer: "Offer",
  deposit_paid: "Deposit paid",
  visa_granted: "Visa granted",
};
export const STAGES = Object.keys(STAGE_NAMES);

const nameOf = stage => STAGE_NAMES[stage] || stage || "a new stage";
const byTime = (a, b) => new Date(a.created_at) - new Date(b.created_at) || Number(a.id) - Number(b.id);

// An automatic move is written by intake_touch (supabase/auto-stage.sql), not by the student or the team.
export const isAutoStage = event => event.source === "crm" && event.type === "stage_change" && event.fields?.auto === true;

// The automatic move nobody has confirmed, undone or replaced yet, or null.
// Undoing one brings back the unconfirmed move before it, if there was one.
export function stageClaim(lead, events) {
  let open = [];
  for (const event of events.filter(e => e.source === "crm").sort(byTime)) {
    const fields = event.fields || {};
    if (isAutoStage(event)) open.push(event);
    else if (event.type === "stage_change" && fields.undo_of != null) open = open.filter(e => Number(e.id) < Number(fields.undo_of));
    else if (event.type === "stage_change" || event.type === "stage_confirmed") open = [];
  }
  const last = open.at(-1);
  if (!last || last.fields.stage !== lead.crm_stage) return null;
  return {
    eventId: last.id,
    stage: last.fields.stage,
    previous: STAGES.includes(last.fields.previous_stage) ? last.fields.previous_stage : "new",
    text: `${nameOf(last.fields.stage)}: student said so, not confirmed`,
  };
}

// What Confirm and Undo send to intake_touch. The fixed request_id means two clicks or two agents save it once.
export function claimAnswer(claim, action) {
  if (action === "confirm") {
    return {
      request_id: `stage-confirm-${claim.eventId}`, source: "crm", type: "stage_confirmed",
      text: `${nameOf(claim.stage)} confirmed`, fields: { stage: claim.stage, confirms: claim.eventId },
    };
  }
  return {
    request_id: `stage-undo-${claim.eventId}`, source: "crm", type: "stage_change",
    text: `Stage moved back to ${nameOf(claim.previous)}`, fields: { stage: claim.previous, undo_of: claim.eventId },
  };
}

export function stageEventTitle({ type, fields }) {
  const { stage, previous_stage: previous, auto, undo_of: undoOf } = fields || {};
  if (type === "stage_confirmed") return `Confirmed: ${nameOf(stage)}`;
  if (undoOf != null) return `Undid the automatic move, back to ${nameOf(stage)}`;
  if (auto === true) return `Moved from ${nameOf(previous)} to ${nameOf(stage)}, student said so`;
  return `Stage moved to ${nameOf(stage)}`;
}
