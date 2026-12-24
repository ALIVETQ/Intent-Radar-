// Every time limit used by My queue and the fresh enquiry rule. Change them here only.
export const TIMES = {
  freshEnquiryHours: 48,         // a housing question this recent is a "new enquiry"
  firstCallMinutes: 15,          // a call is due this long after the message, or after a timer reaches zero
  waitingAfterHours: 24,         // after this, "Waiting N days" replaces the timer
  noAnswerHours: 2,              // a lead who did not answer comes back after this
  noAnswerLimit: 3,              // this many in a row suggests a WhatsApp message instead
  soonMinutes: 10,               // a timer is coral for its last minutes
  undoSeconds: 10,               // how long Undo stays on the page
  quickCallMinutes: [30, 60, 180],
  followUpDays: [1, 3, 7],       // the first is the default
  morningHour: 11,               // "tomorrow" and every follow-up day, local time
  eveningHour: 18,               // "this evening", local time
};
