# Intent Radar

Intent Radar tells a student-housing sales team which leads to call first. It reads each lead's web activity, call notes, WhatsApp messages and CRM stage, and sorts them into High, Medium, Potential and Low intent with a score and plain-English reasons. Messages are read by Gemini through n8n, every score is recomputed in the browser from the lead's events, and the board updates live every 4 seconds.

All data is fake. This is a one-day demo build for a product-intern assignment. See `ARCHITECTURE.md` for the plan, `UI-DESIGN.md` for the visual spec and `DEMO.md` for the 3-minute demo script.

Plain HTML, CSS and JavaScript (ES modules). No framework, no build step, no npm packages in the browser. Data lives in Supabase and is read with `fetch` against its REST API.

## Data flow

```
 Browser (static site on Vercel)
 ┌───────────────────────────────────────────────────────┐
 │ board / queue / drawer  ◀── scoring.js (pure, local)   │
 │        ▲                                               │
 │        │ GET leads + events every 4s                   │
 │        │ POST rpc/intake_touch (every write)           │
 │        ▼                                               │
 │   ┌──────────┐                                         │
 │   │ Supabase │ ◀──────────────────────────────┐        │
 │   └──────────┘                                │        │
 │        ▲                                      │        │
 │        │ fallback: page writes the event      │        │
 │        │ (local keyword reader)               │        │
 │ signal console ── POST {phone,name,source,text} ──▶ n8n ──▶ Gemini
 │                                                   │  (reads fields)
 │                                                   └──▶ saves lead + event
 └───────────────────────────────────────────────────────┘
```

## Scoring in one table

| Signal | Points |
|---|---|
| Web: viewed a listing / saved a room / viewed price / started enquiry | +5 / +10 / +10 / +20 each, capped per type at 15 / 20 / 20 / 40 |
| Message: asked about housing | +15 |
| Message: moving in within 7 / 14 / 30 / 60 / 120 days, counted down from the day it was said | +35 / +30 / +25 / +20 / +10 (nothing after 120 days) |
| Message: university, city and budget all known, from any of the lead's messages | +10 |
| Message: parent involved / objection / booked elsewhere or not interested | +10 / −5 / −40 |
| Recency weight on web and message points | 1.0 up to 14 days, 0.5 up to 30, 0 after |
| Stage points and multiplier: new / applied / offer / deposit paid / visa granted | 0 ×0.6 / 5 ×0.6 / 15 ×1.0 / 30 ×1.0 / 35 ×1.2 |
| First source: counsellor / platform / referral / ambassador / website / Google search / paid ad / unknown | +40 / +35 / +25 / +15 / +10 / +10 / +5 / 0 |
| Recency weight on source points, by the student's last activity (or the created date) | 1.0 up to 14 days, 0.5 up to 30, 0 after |
| No activity for 21 days or more | −10 |

Each message signal counts once per lead, from the newest message that has it, so repeating a message adds nothing, and the newest move-in statement replaces older ones. `score = clamp(behaviour × multiplier + source points + stage points − quiet penalty, 0, 100)`. Buckets: High 70+, Medium 40–69, Potential 15–39, Low below 15. Three overrides set the bucket, in this order. A lead who booked elsewhere or is not interested is Low with a score of 0, until a later message asks about housing again ("reopened"; a plain "hello" does not count). A lead who asked about housing in the last 7 days and has 14 days or fewer left before moving in is High ("urgent move-in"). A lead at deposit paid or visa granted who asked about housing in the last 30 days is High. Leads with equal scores are ordered by last activity, then name. A Medium lead sent by a counsellor or platform gets "Call today" as its next action. All the rules are in `RULES` in `js/scoring.js`; `ARCHITECTURE.md` section 7 describes the original set, without source points.

## Clean intake (Part 1)

Every lead and event is saved by one Postgres function, `intake_touch`, defined in `supabase/part1.sql`. Run that file once in the Supabase SQL Editor before deploying this version: without it nothing can be saved.

- **One student, one lead.** A touch matches a lead by phone, then by email. A partner's own phone or email never matches. If the phone and email belong to two different leads, the phone wins and the lead is tagged "Needs review".
- **Source.** `lead_source` is where the student came from (search, paid, counsellor, platform, referral, ambassador, direct, unknown). The first known one is kept; `latest_source` follows every touch that has a source. The board shows `direct` as "Website" and `search` as "Google search". `events.source` is still the medium: web, whatsapp or call.
- **No double saves.** Each action has one `request_id`. Sending it again returns the first result.
- **Raw log.** Every request is kept in `intake_raw` with its status and any error.

The new tables (`partners`, `lead_identities`, `intake_raw`) have the same open row-level security as the rest. **Anyone with the page can read and change them, including partner contacts and raw messages. Use fake data only.**

The n8n workflow is [n8n/intent-radar-intake.json](n8n/intent-radar-intake.json). It calls the same function with the page's `request_id`, so a slow run never saves a message twice. Import steps are in [n8n/README.md](n8n/README.md).

## Stages that move by themselves

When a message or call note clearly says a further stage is done ("I got my offer from UCL"), the lead moves there and the score changes at once. It never moves backwards. The board shows "Offer: student said so, not confirmed" until an agent presses Confirm or Undo in the drawer. Run `supabase/auto-stage.sql` once, after `part1.sql`, to turn this on. "I paid the deposit" alone is not enough, because it could be a room deposit.

## My queue

The third view, "My queue", shows one agent's leads (Riya or Kabir) in six tabs, which take the place of the intent filters in the side panel: To call, Connected, No answer, Call later, Booked and Lost. Run `supabase/queue.sql` and then `supabase/queue2.sql` once in the Supabase SQL Editor, after `part1.sql`. With only the first one, the tabs and result buttons work, but follow-ups, Undo, Change time and Move back stay hidden. With neither, My queue says it needs setup. The board works either way.

- **Who is in it.** To call has every lead of the agent that has no result yet, in the order High, Medium, Potential, Low. Inside each group the most urgent come first. A lead is always in exactly one tab. Overdue leads also show in the other agent's To call with "Take over". Leads who booked elsewhere or are not interested come last, without a Call button.
- **New enquiry.** A student who asked about housing in the last 48 hours and has not stopped is at least Potential, with the same score. The next action is "Reply today and ask for their move-in date", unless the lead already gets a call: High, or Medium from a counsellor or platform.
- **First-call timer.** A High lead is due a call 15 minutes after the student's latest message, then it is "Overdue". After 24 hours it shows "Waiting N days". Call notes do not restart it.
- **Results.** Connected (with a follow-up), No answer (back in 2 hours; after 3 in a row it suggests a WhatsApp message), Call later, Booked and Lost.
- **Timers.** They are always worked out from the time saved on the lead, so they survive a refresh or a closed page. At zero the lead moves to To call by itself, tagged "Follow-up", "Try again" or "Call back", and the open page says "Time to call". It then has the same 15 minutes before it is overdue. No job runs in the database.
- **New messages.** A message from the student moves the lead to To call from any tab except Booked, where it gets a "New message" tag.
- **Mistakes.** Undo shows for 10 seconds after a save and restores the lead exactly. "Move back to To call" does it later. Both add a step to the timeline and delete nothing; the cancelled result stops counting in the team results.
- **Saving.** One function, `queue_step`, saves each step with its lead update. Results are kept in `call_results`, apart from the events, so they never change the score.
- **On the board and in the drawer.** A Booked lead has a "Booked" tag and the next action "Booked, no call needed"; a Lost lead has a "Lost" tag and "Lost, no call needed". Both go away when the student writes again.
- **Team results.** Average time from the student's message to the first Connected, No answer or Booked, plus overdue and booked counts for both agents.

All these time limits are in `js/times.js`. `call_results` has the same open row-level security as the other tables: **fake data only**.

## What I would build next

- Connect the real WhatsApp Business API, call recorder and site tracker instead of the signal console.
- Store each lead's score and bucket with a history, so a manager can see how intent changed over time.
- Alert the owner (email or WhatsApp) when a lead turns High.
- Add authentication and proper row-level security, so each owner sees and edits only their leads.
- Owner assignment rules (by university, intake or workload) instead of round-robin.

## Limits

- All data is demo data. The 15 leads and their events are invented.
- Row-level security is deliberately open: anyone with the page can read and write the demo tables.
- The Supabase publishable key ships in the browser. That is how publishable keys work, and it is safe only because the data is fake and the policies are open by design.
- The signal console simulates WhatsApp messages, call notes and web events. Nothing here receives real customer messages.

## What is simulated

Web events, call notes and WhatsApp messages are typed in by the presenter. In production they would come from the site tracker, the call recorder and the WhatsApp Business API.

## Run locally

The JavaScript uses ES modules, so the page must be served over `http://`. Opening `index.html` directly from disk (`file://`) will not work: the browser blocks module scripts there.

From the project folder, start any static server. With Node installed:

```
npx serve .
```

Then open the address it prints (usually http://localhost:3000).

Without Node, Python works too:

```
python -m http.server 8000
```

Then open http://localhost:8000.

The page should list 15 leads and show 69 events. If it says it could not reach the database, check your connection and press Retry.

## Run the tests

The scoring rules in `js/scoring.js` have tests that use Node's built-in runner. They need no install and no dependencies. You need Node 22.12 or newer, which loads the ES module files without a `package.json`.

```
node --test
```

- `test/scoring.test.mjs` covers every rule with hand-made events on fixed dates.
- `test/scoring.real-data.test.mjs` reads the live data and checks that it matches a fresh demo reset: scores, buckets, sources, queue tabs and team results (`supabase/demo-expected.js`). It fails once the data has been changed, so run `supabase/demo-reset.sql` first. If Supabase cannot be reached, this test is skipped.

- `test/intake.test.mjs` covers source names, the shared `request_id` and the workflow in `n8n/intent-radar-intake.json`.
- `test/queue.test.mjs` covers the queue: every move between tabs, the timers, the order and the team results.
- `test/intake.db.test.mjs` runs `supabase/part1.sql`, `auto-stage.sql`, `queue.sql`, `queue2.sql` and `demo-reset.sql` on a throwaway local Postgres, never on Supabase. It is skipped unless its two packages are installed. To run it:

```
npm install --no-save --no-package-lock embedded-postgres@17.12.0-beta.19 pg
node --test test/intake.db.test.mjs
```

## Simulating signals

The console at the bottom of the page (click it or press **S**) is where the presenter plays the student.

1. Pick a lead, or "New lead…" to create one (name plus a phone like `+919812345678`).
2. Set where they came from. Counsellor, Platform and Ambassador show a Partner box; Referral asks for the phone of the person who referred them. A lead's first source never changes, so pick "New lead…" to test another channel.
3. Choose WhatsApp, Call note or Web. For messages, type one or use a "Try:" sample, then press Send (or Enter).
4. The read-out shows what was understood. The lead's row pings, its score counts to the new value, it moves if its bucket changes, and a toast appears top-right. Click the toast to open the lead.

Messages are read by Gemini through n8n (see Live extraction below). If n8n is unavailable, the page reads them with its built-in keyword rules instead.

These are simulated signals. In production, web events would come from the site tracker, call notes from the call recorder and WhatsApp messages from the WhatsApp Business API.

## Live extraction

WhatsApp messages and call notes are read by Gemini through an n8n workflow. `N8N_WEBHOOK_URL` in `js/config.js` points at its production webhook.

- The page posts `{phone, name, source, text}` to the webhook. n8n asks Gemini for the eleven fields, saves the lead (if the number is new) and the event in Supabase, and answers `{ok, event_id, fields}`. The page then reloads its data and does not write anything itself. The read-out says `READ BY: GEMINI`.
- If the webhook fails, answers `ok: false`, or takes more than 10 seconds, the page reads the message with its local keyword rules (`js/signal.js`) and writes the event itself. The read-out says `READ BY: LOCAL RULES (webhook unavailable)`.
- Set `N8N_WEBHOOK_URL` to `""` to use the local rules only.

Gemini usually answers in 4 to 7 seconds, so the Send button shows "Sending…" for that long. The workflow is described in [n8n/README.md](n8n/README.md), and its export is `n8n/intent-radar-intake.json`. No secret keys are stored in this repository: the Gemini key lives in n8n, and Supabase is reached with the publishable key only.

## Reset demo data

Every send and every stage click writes real rows to Supabase. Before each demo, paste `supabase/demo-reset.sql` into the Supabase **SQL Editor** and run it. **It deletes every lead, event, saved intake and call result**, keeps the partners, and puts back the 15 original leads and their 69 events with dates counted back from now. It also adds sources and past call results: 5 High, 4 Medium, 2 Potential and 4 Low leads, 3 bookings, and at least one lead in every queue tab.

Start within an hour and a half: that is when the first timer (Ananya Rao, No answer) reaches zero.

## Linking to a lead

Click any row on the board, or focus it and press Enter, to open that lead's detail drawer. The address bar updates to something like `http://localhost:3000/#lead=+919800000004`. Reloading the page, or sharing that link, opens the same lead.

## StayNear demo site

`demo-site/` is a made-up student-housing marketplace called StayNear, styled to match this dashboard. It is the student's side of the demo. What a student does there shows up on the board within seconds.

**Run it.** Start the same local server at the repo root (`python -m http.server 8000`) and open http://localhost:8000/demo-site/. The site must be served from the repo root because it imports `../js/config.js`, `../js/db.js`, `../js/signal.js` and `../js/scoring.js`. The header has an "Intent Radar" link (on phones it is in the account menu), and the board's footer links back to the site.

**How it connects.**

- **Sign-in** (name, an international phone number and an optional email) finds or creates the lead through `intake_touch`. A new lead gets `crm_stage` "new" and an owner from the board's round-robin `nextOwner`.
- **Tracking** starts only after the visitor accepts. Until sign-in, events carry an anonymous browser ID and no phone; signing in links them to the lead. Each of `listing_view`, `room_saved`, `price_view` and `enquiry_started` is sent at most once per property per browser session. A failed write is retried once after 2 seconds with the same `request_id`.
- **Source.** Every lead and event from the site has the source `direct`, shown as "Website". Other channels are tested in the board's console.
- **Enquiries** go through `sendMessage` from `js/signal.js` as a WhatsApp message, so Gemini reads them through n8n (or the local rules if n8n is down). Their `request_id` starts with `web-enquiry-`, which makes the board's timeline show "Website enquiry". The thank-you screen says which reader it was.
- **Presenter view.** Press **D** on any page. A panel marked "Presenter view, not shown to students" shows the signed-in visitor's live score, bucket, flags, reasons and next best action. It runs `scoreLead` from `js/scoring.js` unchanged and refreshes every 4 seconds. "Reset demo visitor" in the panel signs out and clears everything StayNear stored, so the demo can start again.

The Supabase URL and publishable key come only from `js/config.js`. The site has no keys of its own.

Room pictures and the map are original SVG illustrations in `demo-site/art.js`, coloured from `css/palette.css`. To use real photos instead:

1. Put the file in `demo-site/images/`, named `<property-id>-<1 to 4>.webp`, `.jpg` or `.png`, for example `canal-quarter-1.jpg`.
2. Add the file name to `demo-site/images/photos.json`, for example `["canal-quarter-1.jpg"]`. Only listed files are loaded, so missing photos never cause errors.

City cards on the home page work the same way: put `demo-site/images/cities/<city>.webp`, `.jpg` or `.png` (for example `cities/leeds.webp`) in place and list it in `photos.json` as `"cities/leeds.webp"`. A city without its own photo uses the shared `cities/all.*` if it is listed (it is now: one photo for every card), otherwise a flat leaf-green fill.

A picture without its own photo uses the shared `rooms/all.*` if it is listed (it is now: one bedroom photo for every room picture), otherwise the drawn room.

Photos must be royalty-free or your own. Never copy pictures from another company's website.

## Light and dark mode

The board has a sun/moon button in the header. The demo site is always light. Light is the default look. On a first visit the page follows the system setting (`prefers-color-scheme`); after a click the choice is saved in `localStorage` under `theme` and reaches board tabs that are already open. A small script in the board's `<head>` sets `data-theme` on `<html>` before the first paint, so there is no flash of the wrong theme. All colours, including the illustrations, the favicon and the browser `theme-color`, come from `css/palette.css`; the dark values sit under `:root[data-theme="dark"]`.

## Configuration

`js/config.js` holds three values:

- `SUPABASE_URL`: the project URL.
- `SUPABASE_KEY`: the **publishable** key. It is safe to ship to the browser. Never put the secret or service_role key in this repo.
- `N8N_WEBHOOK_URL`: the n8n production webhook that reads messages with Gemini. Leave it empty to use only the local keyword reader.

## Deploy to Vercel

The site is static, so Vercel serves the files as they are.

1. Sign in at https://vercel.com with GitHub.
2. Choose **Add New → Project** and import the `Intent-Radar-` repository. If it is not listed, use **Adjust GitHub App Permissions** to give Vercel access to it.
3. On the configure screen set **Framework Preset** to **Other**. Leave Build Command and Output Directory empty, and Root Directory as `./`.
4. Press **Deploy**.

After that, every push to `main` redeploys automatically. Open the deployment URL and check that it shows 15 leads and 69 events.
