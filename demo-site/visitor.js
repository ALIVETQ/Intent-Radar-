// The anonymous browser ID and the visitor's tracking choice.
// No ID exists until the visitor accepts, and declining removes it.
// Storage can be missing or throw (private mode, blocked cookies); the ID then lives in memory for this page.

export const VISITOR_ID_KEY = "staynear_visitor_id";
export const CONSENT_KEY = "staynear_consent";
const CHOICES = new Set(["accepted", "declined"]);

const randomId = () => crypto.randomUUID();

export function createVisitorStore(storage, newId = randomId) {
  let memoryId = null;
  let memoryConsent = null;

  const read = key => {
    try { return storage ? storage.getItem(key) : null; } catch { return null; }
  };
  const write = (key, value) => {
    try {
      if (!storage) return false;
      storage.setItem(key, value);
      return storage.getItem(key) === value;
    } catch {
      return false;
    }
  };
  const remove = key => {
    try { if (storage) storage.removeItem(key); } catch { /* ignore */ }
  };

  function consent() {
    const saved = read(CONSENT_KEY);
    return CHOICES.has(saved) ? saved : memoryConsent;
  }

  // Returns the ID, creating one only when the visitor has accepted. Declined or undecided: null.
  function id() {
    if (consent() !== "accepted") return null;
    const saved = read(VISITOR_ID_KEY);
    if (saved) return saved;
    if (memoryId) return memoryId;
    const fresh = newId();
    if (!write(VISITOR_ID_KEY, fresh)) memoryId = fresh;
    return fresh;
  }

  function clearId() {
    memoryId = null;
    remove(VISITOR_ID_KEY);
  }

  function setConsent(choice) {
    if (!CHOICES.has(choice)) return;
    memoryConsent = choice;
    write(CONSENT_KEY, choice);
    if (choice === "declined") clearId();
    else id();
  }

  function clearConsent() {
    memoryConsent = null;
    remove(CONSENT_KEY);
  }

  return { consent, id, clearId, setConsent, clearConsent };
}
