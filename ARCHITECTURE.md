# Intent Radar: architecture and build plan

Read this whole file before writing any code. Build **one phase at a time**, in order, and stop at the end of each phase so the owner can check it. Do not start the next phase on your own.

## 1. What this is

Intent Radar is a small CRM that tells a student-housing sales team which leads to call first.

It was made for a product-intern assignment at University Living, a student housing marketplace. The brief: *use web/app activity, call conversations, WhatsApp conversations and CRM data to sort leads into High, Medium, Potential and Low intent, so the sales team can convert more.*

The leads are Indian postgraduate students heading to London universities. They go through three housing phases, and the same click means different things in each:

| Housing phase | Student's state | What it means for scoring |
|---|---|---|
| Browsing | Researching, has no offer yet | Low urgency, so behaviour counts less (multiplier 0.6) |
| Committing | Has an offer or has paid a deposit | Normal weight (multiplier 1.0) |
| Scrambling | Visa granted, flying soon | Highest urgency (multiplier 1.2) |

Parents often pay, so a message from a parent is a buying signal.

**This is a one-day demo build.** All data is fake. Favour simple, explainable and working over clever.

## 2. Hard constraints

- **No framework and no build step.** Plain HTML, CSS and JavaScript (ES modules). No npm packages in the browser app.
- **No Supabase client library.** Talk to Supabase with `fetch` against its REST API (section 6).
- **Static hosting on Vercel**, deployed from this GitHub repo. Every push to `main` redeploys.
- **No login.** Row Level Security is deliberately open for the demo. Never put real personal data in this project.
- **Never insert untrusted text with `innerHTML`.** Event text comes from message boxes. Use `textContent` or escape it.
- **Do not rely on localStorage** for anything that matters.
- Keep every file small and readable. A reviewer should be able to open `scoring.js` and explain a score out loud.
- Commit at the end of each phase with a clear message.

## 3. Architecture

```
 ┌──────────────────────────── browser (static site on Vercel) ───────────────────────────┐
 │  main.js ──▶ ui.js (screens)                                                           │
 │     │                                                                                  │
 │     ├─▶ db.js ───────────────────────── fetch ──▶  SUPABASE (Postgres + REST)          │
 │     │      read leads, events (poll every 4s)                  ▲                       │
 │     │      write web events, new leads, stage changes          │                       │
 │     │                                                          │ n8n writes the        │
 │     ├─▶ scoring.js  (pure function, no network)                │ message event here    │
 │     │      lead + events ─▶ score, bucket, reasons, next action│                       │
 │     │                                                          │                       │
 │     └─▶ signal.js ─── WhatsApp / call text ──▶ POST ──▶  N8N WEBHOOK ──▶ Gemini        │
 │            (falls back to a local keyword reader if n8n fails)   (extract fields)      │
 └────────────────────────────────────────────────────────────────────────────────────────┘
```

**Who writes what**

| Writer | Writes | Why |
|---|---|---|
| Browser page | `web` events, new leads, CRM stage changes | Structured, no language model needed |
| n8n workflow | `whatsapp` and `call` events | Free text needs Gemini to extract fields first |
| Seed SQL | the 15 starting leads and 69 events | Demo data |

**The score is never stored.** `scoring.js` recomputes it from a lead's events every time the page refreshes. This keeps the score always consistent with its reasons.

## 4. Repository layout

```
/
├─ index.html
├─ css/styles.css
├─ js/
│  ├─ config.js        (Supabase URL, publishable key, n8n webhook URL)
│  ├─ db.js            (all Supabase REST calls)
│  ├─ scoring.js       (the rulebook, pure functions)
│  ├─ signal.js        (send text to n8n, local fallback reader, page writes)
│  ├─ panel.js         (the signal console at the bottom of the page)
│  ├─ ui.js            (board rendering and shared helpers)
│  ├─ drawer.js        (lead detail drawer)
│  ├─ radar.js         (radar view)
│  └─ main.js          (startup, polling, wiring)
├─ test/scoring.test.mjs   (node --test, no dependencies)
├─ test/signal.test.mjs    (fallback reader cases)
├─ supabase/
│  ├─ schema.sql
│  └─ seed.sql         (the owner will add intent-radar-seed.sql here, renamed)
├─ n8n/intent-radar-intake.json   (exported workflow, added in Phase 5)
├─ ARCHITECTURE.md     (this file)
└─ README.md
```

`config.js` holds three values. The owner will give you the key. Leave placeholders in the commit if the key is not provided.

```js
export const CONFIG = {
  SUPABASE_URL: "https://ppfixzlzegxlcvtmemet.supabase.co",
  SUPABASE_KEY: "PASTE_PUBLISHABLE_KEY_HERE",   // browser-safe publishable key only
  N8N_WEBHOOK_URL: "",                           // set in Phase 5
};
```

Never use or ask for the Supabase secret or service_role key.

## 5. Data model (already created in Supabase)

The tables and the 15 seed leads **already exist**. `schema.sql` in the repo is a reference copy.

```sql
create table leads (
  id uuid primary key default gen_random_uuid(),
  name text, phone text unique not null, city text,
  course text, university text, intake text,
  crm_stage text default 'new', owner text,
  created_at timestamptz default now()
);
create table events (
  id bigint generated always as identity primary key,
  lead_phone text references leads(phone),
  source text check (source in ('web','call','whatsapp','crm')),
  type text, text text, fields jsonb default '{}',
  created_at timestamptz default now()
);
-- RLS enabled with open "demo" policies for role anon on both tables.
```

**`crm_stage`** is one of: `new`, `applied`, `offer`, `deposit_paid`, `visa_granted`.

**Event types by source**

| source | type values | notes |
|---|---|---|
| `web` | `listing_view`, `room_saved`, `price_view`, `enquiry_started` | `fields` is `{}` |
| `whatsapp` | `message` | `fields` holds the extracted fields below |
| `call` | `call_note` | same extracted fields |
| `crm` | `stage_change` | `fields` is `{"stage": "offer"}`; timeline only. An automatic move adds `auto: true`, `previous_stage` and `from_event`; Undo adds `undo_of` |
| `crm` | `stage_confirmed` | an agent confirmed an automatic move; `fields` is `{"stage", "confirms"}` |

**Extracted fields** (the `fields` JSON on `whatsapp` and `call` events). Every key is always present.

```json
{
  "asked_housing": true,
  "move_in_days": 33,
  "university": "City, University of London",
  "city": "London",
  "budget_gbp": 1100,
  "parent": false,
  "objection": null,
  "status": "active",
  "intake": "Jan 2027",
  "visa_status": "granted",
  "stage_claim": "visa_granted"
}
```

- `asked_housing`: boolean. The person asked about rooms, prices, areas, availability, how to book, or when to book.
- `move_in_days`: integer days from the message date to move-in, or `null` if unknown.
- `university`, `city`, `intake`, `visa_status`, `objection`: string or `null`.
- `stage_claim`: the furthest stage the student clearly says is done (`"applied"`, `"offer"`, `"deposit_paid"`, `"visa_granted"`), or `null`. Missing on older events.
- `budget_gbp`: monthly budget in pounds as an integer, or `null`.
- `parent`: true if a parent or guardian is the one writing or speaking.
- `status`: `"active"`, `"booked_elsewhere"` or `"not_interested"`.

## 6. Supabase REST access

Base URL is `SUPABASE_URL + "/rest/v1/"`. Send this header on every request: `apikey: <publishable key>`.
Send the key **only** in the `apikey` header. Do not send it as a Bearer token. If you get a 401, stop and tell the owner.

| Need | Request |
|---|---|
| All leads | `GET /leads?select=*` |
| All events | `GET /events?select=*&order=created_at.asc` |
| New event | `POST /events` with a JSON body, header `Prefer: return=minimal` |
| New lead | `POST /leads` with a JSON body |
| Change stage | `PATCH /leads?phone=eq.<urlencoded phone>` with `{"crm_stage":"offer"}` |

URL-encode phone numbers (`+` becomes `%2B`). Reading all events each poll is fine at this size (about 70 rows).

## 7. The scoring rulebook (exact)

Implement this in `scoring.js` as written. Do not add rules. Keep every number in one `RULES` object at the top of the file so it is easy to retune and easy to explain.

**Event age** is measured from `created_at` to now, in days.

**Recency weight:** age ≤ 14 days → `1.0`; ≤ 30 days → `0.5`; older → `0`.

**Web events** (`source = 'web'`), each multiplied by its recency weight. The weighted sum of each type is capped, so repeated clicks stop adding points:

| type | points each | cap on the weighted sum |
|---|---|---|
| `listing_view` | +5 | 15 |
| `room_saved` | +10 | 20 |
| `price_view` | +10 | 20 |
| `enquiry_started` | +20 | 40 |

**Message events** (`source = 'whatsapp'` or `'call'`). Each signal counts **once per lead**, however many messages repeat it. It is taken from the newest message that carries it and multiplied by that message's recency weight, so sending the same message twice adds nothing.

| signal | points | which message counts |
|---|---|---|
| `asked_housing` is true | +15 | the newest one where it is true |
| move-in within 7 days | +35 | the newest one with a `move_in_days` (the latest word wins) |
| move-in within 8 to 14 days | +30 | same |
| move-in within 15 to 30 days | +25 | same |
| move-in within 31 to 60 days | +20 | same |
| move-in within 61 to 120 days | +10 | same |
| move-in over 120 days, or no `move_in_days` | 0 | |
| `university`, `city` and `budget_gbp` all known | +10 | the newest non-null value of each, possibly from three different messages; weighted by the newest message that gave one of them |
| `parent` is true | +10 | the newest one where it is true |
| `objection` is not null | −5 (also raise a "price objection" or objection flag) | the newest one with an objection |
| `status` is `booked_elsewhere` or `not_interested` | −40 | the newest one with such a status |

**Move-in counts down.** `move_in_days` is counted from the day the message was sent. The tier uses `remaining = max(0, move_in_days − age of that message in days)`, so "in 7 days" said 5 days ago is 2 days away (the 7-day tier), and "in 40 days" said 12 days ago is the 30-day tier.

**Stopped and reopened.** A lead is **stopped** when the newest message with `booked_elsewhere` or `not_interested` has no **later** message or call with `asked_housing` true. A later "hello" does not reopen the lead; only a new housing question does, and the lead then gets the flag "reopened". The −40 from that message still counts, with its recency weight, after a reopen.

**CRM points** come from the lead's **current** `crm_stage`, not from events. They are not multiplied or decayed:

| stage | points | behaviour multiplier |
|---|---|---|
| `new` | 0 | 0.6 |
| `applied` | 5 | 0.6 |
| `offer` | 15 | 1.0 |
| `deposit_paid` | 30 | 1.0 |
| `visa_granted` | 35 | 1.2 |

**Formula**

```
behaviour = (each web type, capped) + (each message signal, counted once)
total     = behaviour × stage_multiplier + crm_points
if the newest event is 21 or more days old:  total −= 10     (flag "gone quiet")
score     = clamp(round(total), 0, 100), or 0 if the lead is stopped
rawTotal  = total (the arithmetic before rounding, clamping or the stopped override)
```

**Bucket, applied in this order**

1. If the lead is stopped (see above) → **Low**, and the score is shown as 0. A breakdown line of kind `override`, "Booked elsewhere or not interested, score set to 0", explains the gap between `rawTotal` and the score.
2. Else if the newest move-in statement was sent in the last 7 days and has 14 days or fewer **remaining**, **and** a message from the last 7 days asked about housing → **High** (urgent move-in override, flag "urgent move-in"). This lets a brand-new lead who needs a room now reach High, even though the ×0.6 multiplier keeps their score low.
3. Else if stage is `visa_granted` or `deposit_paid` **and** any message event within the last 30 days has `asked_housing` true → **High** (override).
4. Else score ≥ 70 → **High**; ≥ 40 → **Medium**; ≥ 15 → **Potential**; otherwise **Low**.

The urgent and deposit/visa overrides change the bucket only; the score stays the number the formula gives. Only the stopped rule also changes the score, to 0.

**Board order.** Leads sort by bucket (High, Medium, Potential, Low), then score (highest first), then last activity (newest first), then name, then phone, so leads with equal scores always appear in the same order (`compareLeads` in `js/scoring.js`).

**Output shape of `scoreLead(lead, events, now)`**

```js
{
  score: 82, bucket: "High", stage: "visa_granted",
  reasons: [ { label: "Visa granted", points: 35, source: "crm" }, ... ],  // all contributions, largest first
  flags: ["parent involved", "price objection", "gone quiet", "stopped / booked elsewhere"],
  lastActivityAt: "2026-12-05T10:12:00Z",
  nextAction: { title, detail, suggestedMessage }
}
```

Show the **top 3 reasons** on the board and the full breakdown in the detail view. Reasons must read as plain English ("Asked about price or availability", "Moving in within 60 days").

**Next best action**

| Situation | Title | Suggested message |
|---|---|---|
| High | Call within 15 minutes | "Hi {first}, congratulations on {visa / your deposit}! I have rooms near {university} available for {intake}. Can I call you in the next 15 minutes?" |
| Medium | Send shortlist within 48 hours | "Hi {first}, here are three options near {university} within your budget. The ones on your list go quickly. Want me to hold one?" |
| Potential | Nurture and check weekly | "Hi {first}, here is a short guide to student housing in London and the key dates to know." |
| Low and stage is `offer` or `deposit_paid` and flag "gone quiet" | One last re-engagement | "Hi {first}, your {intake} start is close. Still looking for a room? I can send live options today." |
| Low (other) | Stop active selling | "Hi {first}, a short monthly note: rooms near {university} for {intake} are still open if your plans change. No need to reply." Monthly update only. |
| Flag "stopped / booked elsewhere" | Close the lead, no further outreach | No message. |

Use the lead's first name; fall back to "there". Use `{university}` from the lead record.

## 8. Expected results on the seed data (use as the test)

Scores below are what the rulebook gives **when the seed was loaded within about a day**, because ages in the seed are relative to load time. If the seed was loaded long ago, re-run the seed SQL first. **The buckets must match exactly. Scores may differ by a few points** if the data is a day or more old.

| Lead | Stage | Score | Bucket |
|---|---|---|---|
| Aarav Nair | visa_granted | 100 | High |
| Priya Deshmukh | deposit_paid | 95 | High |
| Vikram Singh | offer | 80 | High |
| Zoya Khan | visa_granted | 83 | High |
| Karan Malhotra | offer | 68 | Medium |
| Meera Joshi | offer | 60 | Medium |
| Sneha Kulkarni | applied | 41 | Medium |
| Ananya Rao | applied | 32 | Potential |
| Dev Patel | new | 21 | Potential |
| Ishita Banerjee | applied | 20 | Potential |
| Neha Reddy | new | 21 | Potential |
| Arjun Kapoor | offer | 5 | Low (gone quiet, gets the re-engagement action) |
| Tanvi Shah | offer | 0 | Low (booked elsewhere) |
| Rahul Mehta | new | 0 | Low |
| Simran Gill | applied | 0 | Low (not interested) |

Totals: 4 High, 3 Medium, 4 Potential, 4 Low.

This is the original seed, before leads had a source. `supabase/demo-reset.sql` adds sources, which changes some scores; `supabase/demo-expected.js` has the current values.

The unit tests should build their own events with fixed dates rather than rely on live data, and should cover each rule, the cap on listing views, the override, and the three Low cases.

## 9. Screens

**Look and feel.** A calm sales-operations tool, built to be scanned fast. Summary first, detail on demand. Use real content, not placeholders. Light theme by default with a working dark theme through CSS variables. Define the colour tokens once. Encode bucket state with a pill that carries a text label, not colour alone. Use tabular numbers for scores. Visible keyboard focus. Layout works at phone width (about 400px) with no sideways page scroll. Avoid the generic AI-dashboard look.

**Screen 1: Lead board (the default view)**
- Four summary tiles: High, Medium, Potential, Low. Each shows its count and is a filter when clicked.
- Ranked list: bucket order High, Medium, Potential, Low, then score high to low.
- Each row: name, course and university, bucket pill, score with a small bar, top 3 reasons as chips, flags, last activity ("2 days ago"), owner, next action title.
- Clicking a row opens Screen 2.

**Screen 2: Lead detail** (a side panel or a page; either is fine)
- Header: name, phone, university, intake, stage, owner, bucket pill and score.
- **Why this score:** full breakdown of every contribution with points, and the stage multiplier shown.
- **Timeline:** every event newest first, with an icon and label by source (web, call, WhatsApp, CRM), relative time and the text.
- **What was understood:** the extracted fields from the latest message or call, shown as labelled values.
- **Next best action:** title, detail and the suggested message with a Copy button.

**Screen 3: Live signal panel** (always reachable, for example a button or a side drawer)
- Pick a lead from a dropdown, or choose "New lead" and type a phone number (and optional name).
- **Web signals:** buttons for viewed listings, saved a room, viewed price, started an enquiry. Each writes a `web` event.
- **Message box:** a text area, a switch between WhatsApp and Call note, and a Send button. See section 10.
- **CRM:** a dropdown to change the lead's stage. It PATCHes the lead and writes a `crm` `stage_change` event.
- After any signal, refresh immediately. If a lead changes bucket, show a toast: "Karan Malhotra moved Medium → High". Highlight the row briefly.
- Show the extracted fields returned for a message so the viewer sees what was understood.

**Polling.** Reload leads and events every 4 seconds, and immediately after any write. Do not flash or reset scroll position on refresh. Compare buckets before and after to detect moves.

**States.** Provide loading, empty, and error states. If Supabase is unreachable, show a clear message with a Retry button.

## 10. Message flow and the n8n contract

`signal.js` sends WhatsApp and call text to n8n. When n8n answers `ok`, the page does **not** write these events; n8n does.

**Request:** `POST {N8N_WEBHOOK_URL}` with JSON.

```json
{ "phone": "+919800000003", "source": "whatsapp", "text": "Can you send options near Uxbridge?", "name": "Vikram Singh" }
```

`source` is `"whatsapp"` or `"call"`. `name` is optional and used only when creating a new lead.

**Response** (returned by a Respond to Webhook node, JSON, within a few seconds):

```json
{ "ok": true, "event_id": 130, "fields": { "...all keys from section 5..." } }
```

**Timeout and fallback.** Abort the request after 10 seconds, or if the URL is empty or the call fails. Then use the local fallback reader: a small keyword function in `signal.js` that returns the same `fields` shape (for example: words like price, available, room, book set `asked_housing`; "visa" plus "got/granted" sets `visa_status`; numbers after £ or "budget" set `budget_gbp`; "mother", "father", "mom", "papa" set `parent`; "stop", "not interested", "already booked" set `status`). In the fallback case the **page** writes the event to Supabase itself, and shows a small notice: "Used the built-in reader (n8n unavailable)".

### n8n workflow: `Intent Radar intake`

Built in the owner's n8n cloud account. Gemini credential `Gemini intent radar` already exists. Export the finished workflow to `n8n/intent-radar-intake.json`.

1. **Webhook** node. Method POST, respond with "Using Respond to Webhook node". Under options, allow origins `*` (CORS). Use the **production** URL, and the workflow must be **active**.
2. **Gemini** node (a Flash model), with a prompt like the one below. Ask for JSON only. Pass in today's date so relative dates can be turned into days.
3. **Code** node: parse the model output, fill any missing key with its default, coerce types (`budget_gbp` and `move_in_days` to integers or null), and force `status` to one of the three allowed values.
4. **HTTP Request**, create the lead if it does not exist: `POST {SUPABASE_URL}/rest/v1/leads?on_conflict=phone` with header `Prefer: resolution=ignore-duplicates`, body `{ "phone", "name" }`.
5. **HTTP Request**, insert the event into `events`: `lead_phone`, `source`, `type` (`message` for whatsapp, `call_note` for call), `text`, `fields`.
6. **Respond to Webhook**: return `{ ok, event_id, fields }`.

Both Supabase requests carry header `apikey: <publishable key>` and `Content-Type: application/json`. Step 5 should use `Prefer: return=representation` so `event_id` can be returned.

**Extraction prompt (starting point)**

```
You read one message or call note from or about a student planning to study in the UK.
Today is {{ $now.toFormat('yyyy-MM-dd') }}. Messages may be in English, Hindi or Hinglish.
Return ONLY a JSON object with exactly these keys and no others:
asked_housing (boolean: asked about rooms, prices, areas, availability or how/when to book),
move_in_days (integer days from today until they need to move in, or null),
university (string or null), city (string or null), budget_gbp (integer, monthly pounds, or null),
parent (boolean: a parent or guardian is writing or speaking),
objection (short string such as "price too high", or null),
status ("active", "booked_elsewhere" or "not_interested"),
intake (string like "Jan 2027" or null), visa_status (string or null).
Do not guess. Use null when the text does not say.
Message: {{ $json.body.text }}
```

## 11. Phases

Stop after each phase, report what works, and wait. Each phase ends with a commit.

| Phase | Name | Rough time |
|---|---|---|
| 0 | Skeleton, connection, deploy | 20 min |
| 1 | Scoring engine and tests | 30 min |
| 2 | Lead board | 45 min |
| 3 | Lead detail | 45 min |
| 4 | Live signal panel (no n8n yet) | 45 min |
| 5 | n8n workflow and connection | 60 min |
| 6 | Polish and demo readiness | 30 min |
| 7 | Stretch (only if asked) | optional |

### Phase 0: Skeleton, connection, deploy
- Create the file layout from section 4, `config.js`, and `db.js` with `getLeads()` and `getEvents()`.
- `index.html` shows a plain list of the 15 lead names and the total event count, nothing else.
- Add `README.md` with how to run locally (`npx serve .` or any static server) and how to deploy.
- **Done when:** the page deployed on Vercel shows 15 leads and 69 events. Tell the owner how to import the repo into Vercel if it is not connected yet.

### Phase 1: Scoring engine and tests
- Implement `scoring.js` exactly per section 7, with `RULES` at the top and `scoreLead(lead, events, now)` exported. It must run in both the browser and Node.
- Write `test/scoring.test.mjs` with `node --test`. Cover every rule with small hand-made cases, the listing-view cap, the visa/deposit override, "gone quiet", and the three Low cases.
- Add a second test that loads real data from Supabase (skippable if offline) and checks the bucket table in section 8.
- **Done when:** `node --test` passes, and the real-data test reproduces the 4 / 3 / 4 / 4 bucket split.

### Phase 2: Lead board
- Summary tiles, ranked list, bucket filters, top-3 reason chips, flags, last activity, owner, next action title.
- Polling every 4 seconds without flicker. Loading, empty and error states.
- **Done when:** the board matches the section 8 table, filters work, and it is usable at phone width.

### Phase 3: Lead detail
- Detail panel with score breakdown, timeline, extracted fields, and next action with a working Copy button.
- Show the stage multiplier explicitly in the breakdown.
- **Done when:** for Karan Malhotra the panel shows 68, the price objection flag, and a Medium bucket with a sensible message. For Arjun Kapoor it shows the re-engagement action.

### Phase 4: Live signal panel, without n8n
- Web signal buttons, stage dropdown, new-lead flow and the message box.
- The message box uses only the **local fallback reader** for now, and the page writes the event itself.
- Bucket-change toast and row highlight.
- **Done when:** clicking "started an enquiry" on Dev Patel visibly raises his score, and typing "Got my visa, need a room near UCL by 10 Jan, budget 1200" on a Potential lead moves them up a bucket.

### Phase 5: n8n workflow and connection
- Owner builds the n8n workflow from section 10 (Claude Code writes the exact node settings and the exported JSON file; the owner enters credentials in n8n).
- Set `N8N_WEBHOOK_URL`, send messages through n8n, show the returned fields, keep the 10-second fallback.
- **Done when:** a Hinglish message such as "Jan se room chahiye, budget 800" arrives in Supabase through n8n with sensible fields, and the board updates within a few seconds.

### Phase 6: Polish and demo readiness
- Finish loading and error states, check the dark theme, keyboard focus, phone layout.
- Add a small "Reset demo" instruction in the README (re-run `seed.sql`).
- Write a one-page demo script in the README: open the board, explain one High and one Low lead from their reasons, then send a message live and watch a lead move.
- **Done when:** the owner can run the demo end to end twice in a row without touching the code.

### Phase 7: Stretch (only if asked)
- Store `score` and `bucket` on `leads` after each recompute.
- n8n alert (email or message) when a lead becomes High.

## 12. Working rules for Claude Code

- One phase at a time. Stop and report at the end of each.
- Ask the owner for the Supabase publishable key and the n8n webhook URL when needed. Never invent them.
- If something in this file looks wrong or contradicts what you see in the data, say so and stop, rather than silently changing the rules.
- Keep `RULES` and the expected-results table in sync with any change the owner approves.
- Keep the README honest about what is simulated: web events, call notes and WhatsApp messages are typed in by the presenter. In production they would come from the site tracker, the call recorder and the WhatsApp Business API.
