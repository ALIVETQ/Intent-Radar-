# Intent Radar: visual design and motion spec

> **Colour note (December 2026):** the colours in this document describe the original dark, lime-accent design. The project now uses a light cream, forest green and coral theme. The current colours and their roles live only in `css/palette.css`; where this document names a colour, follow the palette file instead. Layout, type sizes and behaviour below still apply.

Read this together with `ARCHITECTURE.md`. **This file overrides the "Look and feel" paragraph in section 9 of `ARCHITECTURE.md`.** Everything about data, scoring, files and phases there still applies. Nothing here changes the scoring rules.

**The theme is dark only.** There is no light theme, no theme toggle and no `prefers-color-scheme` branching. Build one dark palette and make it excellent.

The look: a dark, warm-charcoal page with **one lime accent**, an editorial serif for display, a grotesk for UI, and mono caps for labels. Someone opening it should see which leads are lit (High) and what just changed within two seconds.

## 1. The idea

**Intent is brightness, and the whole product is a radar.**

- Every lead has a tone. High is lit lime; Medium, Potential and Low fade from `--ink` to `--muted` to `--dim`. There is one accent hue in the product (lime), plus red for the live dot and negative points. Everything else is warm charcoal and off-white.
- Every signal is a ping. When something happens to a lead, the interface answers with a visible ping and a visible move.
- The signature screen is a **Radar view**: leads are blips on concentric rings, High in the middle. When a message arrives, the blip pings and slides to its new ring while the viewer watches.

Keep the Board (a ranked table) as the working screen. The Radar is the showpiece for the demo.

## 2. Anti-slop rules

These are the habits that make generated interfaces look generated. Treat every one as a bug.

**The specificity test.** For every element, ask: could this be pasted into any other SaaS dashboard unchanged? If yes, redo it using this product's own content: leads, intake months, halls, deposits, CAS, visa.

**The accent rule**
- Lime (`--lime`) appears only on: the High bucket (its label, lit ticks, the row's left edge bar, its numeral, its pipeline segment, its radar ring and blips), the active filter and active view, the primary button, the single highlight block in the page header, the wordmark's "radar", the radar sweep, positive point values, and the keyboard focus ring.
- Red (`--live`) appears only on: the live dot and negative point values (for example −5 objection, −40 booked elsewhere).
- Buckets are told apart by tone, not hue: High = `--lime`, Medium = `--ink`, Potential = `--muted`, Low = `--dim`.
- No other hue anywhere. No blue, orange, purple, teal or grey-blue.

**Shape: no pills, no boxes**
- No `border-radius` above 4px anywhere except circles that are data or signals: the live dot, the ping rings and the radar blips. Buttons are 4px.
- No bordered or filled box around a data value: no bucket pills, no reason chips, no flag badges, no raised or filled active-filter block. Data is plain text, separated by whitespace and 1px hairlines.
- No identical rounded cards. The board is a table of rows with hairlines between them.

**Visual**
- The only fills that fade are the single ambient glow on `body` (section 4) and the radar sweep's trailing wedge (a flat lime fill at 6% opacity). No gradient on any surface, bar, button, text or border.
- No box-shadow, no text-shadow, no blur, no glassmorphism, no glow.
- No sparkle, magic-wand or "AI" icons. No "AI-powered" or "Smart" badges. Nothing in the interface says it was made by a model.
- No emoji. Draw icons as inline SVG.
- No icon-in-a-circle above a title and a blurb. No three-column feature-card grids.
- No avatar-and-bell top bar, no welcome banner.
- No decorative charts or sparklines that show no real data.

**Copy**
- No marketing verbs: unlock, elevate, supercharge, seamless, streamline, empower, leverage, effortless.
- No "Welcome back", no exclamation marks in interface text, no "Oops!", no "Something went wrong". Say what failed and what to do: "Could not reach the database. Check your connection and retry."
- No em-dash asides and no "it's not X, it's Y" phrasing in any label, tooltip or empty state.
- Buttons say exactly what they do: "Send message", "Copy message", "Move to Offer".
- Use the product's own words: intake, halls, deposit, CAS, visa granted, shortlist, move-in.
- No invented testimonials, fake metrics or made-up company names. The 15 seed leads are the only content.

**Code**
- No comments that narrate the obvious, no banner comments, no TODO lists left behind.
- No console.log left in, no dead code, no unused CSS.
- No `!important` except inside the reduced-motion block.
- Magic numbers belong in `RULES` (scoring) or in the CSS tokens. Names are plain and consistent.

**Behaviour**
- No confetti, no bouncing buttons, no parallax, no cursor trails, no looping decoration.
- The only looping animations allowed: the live dot pulse, the skeleton shimmer while loading, the radar sweep and the blip glint it causes. Everything else plays once, in response to a real change.
- No fake "thinking" states. The reading state appears only while a real request is running.
- No animation that restarts on every poll (see section 8).

## 3. Layout

Asymmetric, three zones. Not a centred column.

```
┌───────────────┬──────────────────────────────────────────┬──────────────┐
│ LEFT RAIL     │ MAIN                                     │ DRAWER       │
│ 280px         │ Page header: "Who to call first." + live │ 420px        │
│               │ Pipeline bar and numerals                │ slides over  │
│ wordmark      │ Board (ranked table)  or  Radar          │ main from    │
│ INTENT filter │ ─────────────────────────────            │ the right    │
│ Live signal   │ rows ...                                 │ on row click │
│ panel (Ph. 4) │                                          │ (lead detail)│
└───────────────┴──────────────────────────────────────────┴──────────────┘
```

- The **Live signal panel** is a console docked to the bottom of the page (see section 5), so the viewer sees a message go in and the board react without switching screens. The drawer and the scrim end above it, so a message can be sent while a lead's drawer is open.
- The detail **drawer overlays** the main area. It does not push or resize it.
- **Below 1100px** the rail folds into a top bar: wordmark plus the filter list as one row of text. This frees the full width for the table, so the 5-column board fits at 1024px. **Below 720px** the filter list is hidden (the pipeline numerals still filter) and the signal panel opens as a bottom sheet. Radar is hidden below 700px.
- The board's own layout (7 columns, 5 columns, or two-line rows) follows the **board's width**, through container queries, so it always fits beside the rail. See section 5.
- Side gutter 32px on desktop, 16px on phones. The page body never scrolls sideways.

## 4. Design tokens (dark only)

Define these once in `:root` and style everything through them. Set `color-scheme: dark` on `:root` and `<meta name="theme-color" content="#121514">`. Do not write any light-theme or media-query colour overrides.

```css
:root {
  color-scheme: dark;

  --bg:    #121514;   /* page */
  --bg-2:  #191B1D;   /* hover wipe, skeletons, drawer */
  --line:  #2C2C2C;   /* hairlines, unlit ticks */
  --ink:   #ECEAE3;   /* primary text, warm off-white, never pure white */
  --muted: #A3A59F;   /* secondary text */
  --dim:   #7E817C;   /* tertiary, only for non-critical info */
  --lime:  #D4FF3C;   /* the one accent; text on lime is --bg */
  --live:  #F64F41;   /* only the live dot and negative values */

  --font-display: "Newsreader", Georgia, serif;
  --font-body:    "Inter", "Segoe UI", system-ui, sans-serif;
  --font-mono:    "JetBrains Mono", ui-monospace, Consolas, monospace;

  --r: 4px;           /* the largest radius in the app, except the live dot */
}

[data-bucket="High"]      { --tone: var(--lime); }
[data-bucket="Medium"]    { --tone: var(--ink); }
[data-bucket="Potential"] { --tone: var(--muted); }
[data-bucket="Low"]       { --tone: var(--dim); }
```

**Ambient light.** One fixed radial gradient on `body`, a soft lime glow rising from the bottom right:
`background: radial-gradient(60% 50% at 70% 100%, rgba(212,255,60,0.10), transparent 70%) fixed, var(--bg);`
Nothing else gets a gradient, glow, shadow or blur.

**Working in dark**
- Depth comes from `--bg` / `--bg-2` and 1px `--line` hairlines, never shadows.
- `::selection { background: var(--lime); color: var(--bg) }`, `scrollbar-color: var(--line) transparent`.
- Text is `--ink`, `--muted` or `--dim`. `--ink` (15.3:1) and `--muted` (7.4:1) pass 4.5:1 on `--bg`. `--dim` is 4.65:1 on `--bg` and 4.37:1 on `--bg-2`, so use it only for non-critical text (flags, the Low label, separators).
- Focus ring: 2px `--lime`, 2px offset, on every interactive element.

**Type.** One Google Fonts stylesheet with preconnect and `display=swap`: Newsreader (weights 300 to 400, roman and italic), Inter (400, 500), JetBrains Mono (400, 500). No other fonts.
- **Newsreader**, letter-spacing −0.02em: page title, big numerals, lead names, wordmark.
- **Inter**: everything else.
- **JetBrains Mono**: labels, scores, times, points. Mono labels are uppercase, 11px, letter-spacing 0.08em, `--muted`.
- `font-variant-numeric: tabular-nums` on every score, count and time.

**Type scale:** 11 / 13 / 15 / 20 / 44 / 72, plus named exceptions: 9px for radar ring labels on phones, 12px for inline field errors, 14px for radar blip names, 18px for the toast name, 22px for the board score and the drawer's action title, 26px for the wordmark, and in the drawer 14px for field values and timeline titles, 32px for the lead name and 40px for the score. Big numerals drop to 44px below 720px.

## 5. Components

**Wordmark.** "intent radar" in Newsreader 26px, with "radar" in italic lime. No glyph and no background texture.

**Page header (top of main).** Left: the serif 44px title "Who to call first." with "first." in the highlight block: lime background, `--bg` text, padding `0 0.15em`, radius 4px. This is the only highlight block in the app. Under it, a mono caps meta line with live counts: "15 LEADS · 69 SIGNALS". Right-aligned: the live indicator, a `--live` dot (the only fully round shape) plus mono "LIVE · SYNCED 3S AGO". The seconds reset on every successful poll. If a poll fails it reads "LIVE · STALE 12S" in `--muted` and the dot stops pulsing. The indicator is not an `aria-live` region, because it changes every second.

**Rail filter.** Section label "INTENT" in mono caps. Rows: All, High, Medium, Potential, Low, each plain text with the count right-aligned in mono. No dots, no icons, no fill. Active row: lime text and a 2px lime bar on its left edge. Hover: text goes to `--ink`.

**Pipeline bar.** One 6px bar, four segments with widths proportional to the bucket counts, 2px gaps, square ends. Order left to right **High, Medium, Potential, Low**, matching the numerals. Segment colours `--lime`, `--ink`, `--muted`, `--dim`. Under it, four columns separated by 1px hairlines (not boxed): the count in Newsreader 300 at 72px (High in lime, the others in `--ink`), and the mono caps label under it. Each column is a filter; active = 2px underline in that column's tone.

**The board is a table.** CSS grid on the header row and every data row, so columns align down the page. The header row is mono caps 11px `--muted`, plain text and not clickable, with one hairline below it, sticky at the top of the scroll area. Rows: padding 18px top and bottom, 14px on the left (room for the High edge bar), 1px `--line` between rows, no background. High rows carry a 2px lime bar on the left edge. Hover: a `--bg-2` wipe, nothing else changes.

| Column | Content |
|---|---|
| LEAD | Name in Newsreader 20px `--ink`. Under it "course · university" in Inter 13px `--muted`, one line with ellipsis. If the lead has flags, a third line in mono caps 11px `--dim`, plain text. |
| INTENT | Line 1: bucket label in mono caps in the bucket tone. Line 2: the score in mono 22px `--ink` next to the tick meter. |
| WHY | The top three reasons inline: points in mono (lime if positive, `--live` if negative), then the label in Inter 13px `--ink`. A 1px × 12px hairline between items. A reason wraps as a unit. No boxes. |
| STAGE | `crm_stage` in plain Inter 13px ("Deposit paid"). |
| LAST ACTIVITY | Mono 13px `--muted`, "3d ago". |
| OWNER | Inter 13px `--muted`. |
| NEXT ACTION | Right-aligned. Title in Inter 13px 500 `--ink`, then "→" in the bucket tone. |

Board widths (container queries on the board, so the rail never squeezes it):
- **1060px and wider:** all seven columns, `minmax(0,1.3fr) 150px minmax(0,2.1fr) 92px 104px 64px minmax(0,1.3fr)`, column gap 20px.
- **720 to 1059px:** STAGE and OWNER hidden, `minmax(0,1.5fr) 150px minmax(0,2.4fr) 104px minmax(0,1.2fr)`.
- **Below 720px:** two-line rows. Line 1: name left, score and ticks right. Line 2: bucket label · next action. WHY, LAST ACTIVITY, the course line, flags and the header row are hidden.

**Tick meter** (replaces the heat strip). 24 vertical ticks, 2px wide, 12px tall, 2px apart. Lit ticks = `round(score / 100 × 24)` in the bucket tone; unlit ticks are `--line`. The ticks are built once per row. Updates only toggle a class on the ticks that changed; never rebuild them. This is the product's recognisable detail.

**Source icons** (inline SVG, 1.5px stroke, 16px, `--muted`): web is a cursor, call is a handset, WhatsApp is a speech bubble with a tail (do not copy any logo), CRM is a tag.

**Stage rail** (in the drawer). Five stages on a horizontal 1px `--dim` line: New, Applied, Offer, Deposit paid, Visa granted. Each stage is a 10px square marker (radius 0), filled lime up to and including the current stage and hollow (1px `--muted` outline) after it, with its name under it. Above the rail a mono caps phase label, plain text: BROWSING (new, applied), COMMITTING (offer, deposit paid) or SCRAMBLING (visa granted), followed by the multiplier ("· ×1.2"). Each stage is a button that moves the lead to that stage.

**Buttons.** Primary: lime fill, `--bg` text, 4px radius, Inter 13px 500. Secondary actions are underlined text links in `--ink`. (The Phase 3 brief asked for 6px on "Copy message"; it stays 4px to keep the 4px cap. Change `--r` if the owner prefers 6px.)

**Lead detail drawer.** 440px wide (full width below 720px), `--bg-2` with a 1px `--line` left edge, over a scrim of `rgba(18,21,20,0.72)`. Closes with the X button, Esc or a scrim click. The URL hash mirrors the open lead (`#lead=+919800000001`). Focus moves into the drawer, Tab is trapped inside it, and focus returns to the row on close. Sections, separated by hairlines:
1. Header: name (Newsreader 32px), "course · university · intake" (13px `--muted`), phone in mono and owner; on the right the bucket label, the score in mono 40px and the 24-tick meter.
2. Next best action: title in Newsreader 22px, one line of why in `--muted`, the suggested message as plain text with a 1px left rule, and the lime "Copy message" button ("Copied" for 1.5s). The Close action has no message and no button.
3. Stage rail (above).
4. Why this score: one line per `scoreLead().breakdown` entry, label left and points right in mono (lime or `--live`), with a 3px bar under it scaled to the largest line. A hairline, then TOTAL with the clamped score, and a one-line note when the total was clamped or the gone-quiet −10 applied.
5. What was understood: a two-column list from the latest WhatsApp message or call note. Keys in mono caps 11px `--muted`, values in Inter 14px. Null fields are left out.
6. Timeline: newest first. Mono caps source label, the event title in Inter 14px with any message text in 13px `--muted` under it, relative time on the right in mono (the full timestamp in a title). A 1px `--line` runs down the left with a 6px square node per event: lime if under 24 hours old, `--dim` otherwise.
While the drawer is open, every poll patches it by key: the score tweens, ticks toggle, new timeline events slide in at the top with a 1.2s lime hairline flash, breakdown lines update or insert by key. It never re-renders or re-slides.

**Toast.** Top-right below the live indicator (left of the drawer when it is open; full width on phones). A button with a `--bg-2` background, 1px `--line` border and 4px radius: the lead name in Newsreader 18px, "score 68 → 95" in mono, and the bucket label in its tone. A 1px lime progress line shrinks over 5 seconds, then the toast leaves. Clicking it opens that lead's drawer. Up to 3 stack, newest on top. The stack is `aria-live="polite"`.

**Signal console (Phase 4).** Fixed to the bottom, full width, `--bg-2` with a 1px `--line` top edge. Collapsed it is a 52px strip: "SIMULATE A SIGNAL" in mono caps, "PRESS S" in `--dim`, and an arrow on the right. Clicking it or pressing S (when not typing) expands it to 300px (70vh on phones) by animating height over 280ms `cubic-bezier(.16,1,.3,1)`; the board and drawer get matching bottom padding. Expanded, three columns (stacked on phones):
1. LEAD: a native select of every lead plus "New number…", which reveals name and phone inputs. Errors are one quiet line in mono 12px `--live` under the field.
2. Source as plain text options (WhatsApp, Call note, Web); the active one is `--ink` with a 2px lime underline. Messages: a textarea (500 characters, live count in mono 11px `--dim`), three "Try:" text links, and the lime Send button ("Sending…" and disabled while a request runs; Enter sends, Shift+Enter is a new line). Web: four plain text buttons split by hairlines that write an event at once.
3. READ-OUT: "READ BY: LOCAL RULES" or "READ BY: GEMINI" in mono caps (plus "(webhook unavailable)" in `--muted` after a failed webhook), then one mono "key value" line per extracted field, skipping null and false, fading in 40ms apart. Values that moved the score are lime (or `--live` when they cost points). Failures show here as a readable mono line in `--live`.
On phones the Send button sits in a sticky bar at the bottom of the sheet, above the safe area.

**Signal moment on the board.** After a send: the row scrolls into view if needed, a 1px lime ring (96px, a circle) expands from its left edge over 900ms, the left edge flashes lime, the change shows as mono "+21" (lime), "−40" (`--live`) or "+0" (`--muted`) beside the bucket label for 6 seconds, the score counts from the old value, the ticks toggle, the row moves with FLIP, and the bucket label reads "POTENTIAL → MEDIUM" in lime for 3 seconds. Reduced motion drops the ring, FLIP and count-up and keeps the final values.

**Empty and error states.** Empty: a radar outline in `--line` with no blips and one plain line of text. Error: the same radar at half opacity, a message that says what failed, and a Retry button. After data has loaded once, a failed refresh keeps the data and shows a quiet line: "Could not refresh. Showing data from 15:35. Retry".

## 6. Motion system

Animate **only `transform` and `opacity`** (plus `clip-path` for reveals). Never animate `top`, `left`, `width` or `height` on layout elements. Use the Web Animations API (`el.animate`) for anything driven by data changes, and CSS keyframes for ambient loops.

| Moment | Effect | Duration |
|---|---|---|
| First load | Rows rise 8px and fade in, staggered 25ms apart, capped at 12 rows. They start from visible resting state: use `animation-fill-mode: backwards` | 320ms each |
| Row hover | A `--bg-2` wipe from the left edge (`transform: scaleX(0 to 1)`, origin left) and the name shifts 2px right | 140ms |
| Tick meter, first load | Ticks light left to right, 12ms apart per tick | 160ms each |
| Score change | Number counts up or down (tween); only the ticks that change toggle; a small delta label ("+45", plain mono text, no box) floats up 12px and fades | 600ms, ticks 160ms |
| Reorder | **FLIP**: rows slide from old to new position | 450ms, `--ease-out` |
| Bucket change | Row gets a left-edge flash in the new bucket tone that fades over 1.6s, the bucket label and ticks change tone, the toast enters | 1.6s |
| Pipeline numerals | Digits roll vertically (odometer) when a count changes | 360ms |
| Drawer open | Slides in from the right (`translateX(24px to 0)` plus fade), then its sections stagger in 40ms apart | 320ms |
| Timeline | The vertical line grows downward (`scaleY`, origin top), nodes pop in (`scale(.6 to 1)`) staggered 40ms | 500ms |
| Score breakdown | Segment bars grow from the left in order, each 60ms after the last | 450ms |
| Copy button | Label morphs to "Copied" and a check mark draws itself (`stroke-dashoffset`) | 400ms |
| Signal ping | A ring expands from the affected lead (`scale 1 to 2.6`, opacity .6 to 0) | 900ms |
| Reading a message | Send button becomes "Reading message", a thin scan line sweeps across the textarea | until the reply arrives |
| Fields understood | Extracted fields appear as plain labelled lines (mono caps label, value in `--ink`), one by one, 80ms apart ("MOVE-IN  within 60 days", "BUDGET  £800", "PARENT  yes") | 80ms stagger |
| Skeleton | `--bg-2` bars on the same grid as the real rows, with a slow opacity shimmer while the first load is pending | loop |

**Easing:** default `--ease-out`. Anything that should feel like it lands (blip arriving at a ring, a field line popping in) uses `--ease-spring`. Nothing bounces more than one overshoot.

**Reduced motion.** Respect `prefers-reduced-motion: reduce`. In that mode: no sweep, no pings, no count-up, no FLIP, no stagger. State changes still show through a static edge flash on the row and the toast. Put this at the end of the CSS:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}
```

In JS: `const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;` and skip every tween, FLIP and `.animate()` call when true.

### Snippets to reuse

FLIP reorder (rows must be keyed DOM nodes that are moved, never recreated):

```js
export function flip(container, mutate, ms = 450) {
  if (REDUCED) { mutate(); return; }
  const first = new Map([...container.children].map(el => [el.dataset.key, el.getBoundingClientRect()]));
  mutate();
  for (const el of container.children) {
    const f = first.get(el.dataset.key); if (!f) continue;
    const dy = f.top - el.getBoundingClientRect().top; if (!dy) continue;
    el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }],
               { duration: ms, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
}
```

Number tween:

```js
export function tween(el, to, ms = 600) {
  const from = Number(el.dataset.v ?? 0); el.dataset.v = to;
  if (REDUCED || from === to) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = t => {
    const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(from + (to - from) * e);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
```

Ping and sweep (no gradients: the sweep is a single hairline arm):

```css
.ping { position: relative; }
.ping::after {
  content: ""; position: absolute; inset: 0; border-radius: 50%;
  border: 1.5px solid var(--tone); animation: ping 900ms var(--ease-out) 1 forwards;
}
@keyframes ping { from { transform: scale(1); opacity: .6 } to { transform: scale(2.6); opacity: 0 } }

.sweep {
  position: absolute; left: 50%; top: 0; width: 1px; height: 50%;
  background: var(--line); transform-origin: bottom center; pointer-events: none;
  animation: spin 8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg) } }
```

The ping ring is an outline that scales and fades once. It is the only round outline besides the live dot and radar blips, and it is not a glow.

## 7. The Radar view

The signature screen. A view switch in the page header (mono caps "BOARD" and "RADAR", the active one lime with a 2px underline) swaps the board for the radar. The choice is kept in the URL hash (`#view=radar`, combined with `lead=` when a drawer is open). The pipeline bar, numerals, filters and the signal console stay in place for both views.

**Stage.** One SVG, `viewBox="0 0 800 800"`, square, at most 760px wide and centred. Text and blips sit in an HTML layer on top, positioned in the same 800-unit space with container units, so they render at real pixel sizes at any width.

**Rings**, centred at (400, 400):

| Bucket | Ring radius | Stroke | Label (top right of the ring) |
|---|---|---|---|
| High | 110 | `--lime` at 40% | HIGH 70+ |
| Medium | 200 | `--line` | MEDIUM 40-69 |
| Potential | 290 | `--line` | POTENTIAL 15-39 |
| Low | 365 | `--line` | LOW 0-14 |

The labels are built from `RULES.buckets`, mono caps 11px (9px on phones). The centre shows the High count in Newsreader 44px, lime, with "READY TO CALL" under it; on radars narrower than 520px the count drops to 20px and the caption is hidden.

**Blips.** One button per lead, keyed by phone: a 6px circle in the bucket tone. Radius maps piecewise-linearly from the score (100 → 64, 70 → 110, 40 → 200, 15 → 290, 0 → 365) and is then held inside the lead's bucket band (6 units in from each ring), so overridden leads (a High under 70, or a booked-elsewhere Low with a high score) still sit in the right ring. The High band starts at 64 rather than at the centre so blips never cover the centre count. The angle is a stable FNV hash of the phone number; a new blip within 14 units of another is nudged 5 degrees at a time.

**Labels and tooltip.** High blips always show the first name in Newsreader 14px beside them (to the left when the blip is in the right fifth of the radar). Other names show on hover or focus, and only High names show on touch screens. Hover or focus also shows one tooltip block (`--bg-2`, 1px `--line`, 4px radius): name, bucket and score, next action. Click or Enter opens the lead drawer.

**Sweep.** A 1px lime line from the centre plus a 30-degree trailing wedge at 6% opacity, rotating once every 8 seconds. Each blip glints (scale 1.6 to 1 and an opacity pulse) as the sweep passes. The glint's `animation-delay` is computed once from the blip's angle against the same clock as the sweep, never per frame.

**Live updates.** The SVG is never rebuilt. On each poll only changed blips move: the blip travels to its new place (transform, 700ms ease-out) while a 1px lime trail draws from the old position to the new and fades over 900ms. A bucket change shows "MEDIUM → HIGH" in lime beside the blip for 3 seconds. A new lead fades in with a lime ping ring. Filters fade non-matching blips to 12%.

**Reduced motion.** The sweep stands still at 30 degrees, blips jump without travel or trail, and nothing glints.

## 8. Rules that stop the animation from breaking

1. **Keyed updates, never `innerHTML` rebuilds.** Every row and blip has a stable `data-key` (the phone number). On each poll, compare the new data with the old, update only what changed, and play animations only for those changes. A poll with no changes must do nothing visible.
2. Keep the previous scores and buckets in memory. A change is detected by comparing old to new, which is also how the "moved Medium to High" toast knows what to say.
3. Do not play first-load animations on later refreshes.
4. Do not let animations block interaction. Nothing waits for an animation to finish before a click works.
5. Escape or use `textContent` for any text that came from a message.
6. Visible keyboard focus on every control.
7. Test at 1440px, 1024px and 400px widths.

## 9. Which effects ship in which phase

Phases are the ones in `ARCHITECTURE.md`. Build the effect in the phase listed, and stop at the phase boundary as before.

| Phase | Design and motion work |
|---|---|
| 0 | Fonts, dark tokens, the three-zone layout shell with the wordmark |
| 2 (revised) | Page header with highlight block and live indicator, tone system, pipeline bar in High to Low order, board as an aligned grid table, tick meter |
| 2 | Pipeline bar, ruled table rows, tick meter, first-load stagger, row hover, count-up, FLIP reorder, skeleton |
| 3 | Drawer slide, timeline draw, breakdown bars, stage rail with phase label, copy-button morph |
| 4 | Signal ping, bucket-change flash and toast, delta label, "reading message" state, fields-understood lines |
| 5 | The reading state runs against the real n8n call, with the visible "built-in reader" notice on fallback |
| 6 | **Radar view** with view switch, sweep and glints, blip travel with trail and bucket label, lime focus ring, console polish, favicon, reduced-motion pass, slop check |

**If time runs short, cut in this order** (first item first): Radar sweep glints, then blip trails, then the odometer, then timeline draw. Never cut: keyed updates, the tick meter, the bucket-change flash plus toast, the fields-understood lines, and reduced-motion support. Those carry the demo.

## 10. Slop check before every phase report

Before telling the owner a phase is done, go through this list against the running page. If any answer is no, fix it first.

1. Search the CSS for `border-radius` values over 4px. The only matches allowed are the live dot and, from Phase 4, the ping ring (both are circles by definition).
2. No element wraps a data value in a bordered or filled box.
3. Only one accent hue exists on the page (lime), plus red for the live dot and negative points.
4. Every column's left edges line up across all rows (screenshot and look).
5. No gradient other than the single body glow. No box-shadow, no blur, no emoji.
6. Only fonts: Newsreader, Inter, JetBrains Mono.
7. Contrast: `--muted` and `--ink` pass 4.5:1 on `--bg`. `--dim` is used only for non-critical text.
8. An update with no data change does nothing visible (the live counter text is the only exception).
9. Copy uses the product's own words, with no marketing verbs or filler.
10. It still works with reduced motion on.

## 11. Demo moments to design for

1. **Open on the Board.** The pipeline bar settles and rows rise in. The viewer sees how many leads are lit at a glance.
2. **Click a High lead.** The drawer slides in, the stage rail lights up to "SCRAMBLING ×1.2", the breakdown bars grow. This is "why it is High", visible.
3. **Switch to Radar.** Blips glint as the sweep passes.
4. **Send a message in the signal panel** such as "Jan se room chahiye, budget 800". The scan line runs, the understood fields appear line by line, then the lead's blip pings and travels one ring inward while the toast says it moved.
5. **Switch back to Board.** The same lead has slid up the list and its tick meter has lit further.

Everything in this file serves those five beats.
