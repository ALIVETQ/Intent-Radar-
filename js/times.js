// Every time limit used by My queue and the fresh enquiry rule. Change them here only.
export const TIMES = {
  freshEnquiryHours: 48,   // a housing question this recent is a "new enquiry"
  firstCallMinutes: 15,    // a call is due this long after the message, or after a planned call-back time
  waitingAfterHours: 24,   // after this, "Waiting N days" replaces the timer
  noAnswerHours: 2,        // a lead who did not answer comes back after this
  noAnswerLimit: 3,        // this many in a row suggests a WhatsApp message instead
};
