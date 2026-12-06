# Intent Radar: visual design and motion spec

Read this together with `ARCHITECTURE.md`. **This file overrides the "Look and feel" paragraph in section 9 of `ARCHITECTURE.md`.** Everything about data, scoring, files and phases there still applies. Nothing here changes the scoring rules.

**The theme is dark only.** There is no light theme, no theme toggle and no `prefers-color-scheme` branching. Build one dark palette and make it excellent.

The goal: a sales tool that looks designed for this exact job, not generated from a template. Someone opening it should see *temperature* (which leads are hot) and *movement* (what just changed) within two seconds.

## 1. The idea

**Intent is temperature, and the whole product is a radar.**

- Every lead has a heat: High is hot, Low is cold. The thermal scale is the one colour system in the product. The rest of the interface is monochrome blue-grey, so colour only ever means heat.
- Every signal is a ping. When something happens to a lead, the interface answers with a visible ping and a visible move.
- The signature screen is a **Radar view**: leads are blips on concentric rings, hottest in the middle. When a message arrives, the blip pings and slides to its new ring while the viewer watches.

Keep the Board (a ranked list) as the working screen. The Radar is the showpiece for the demo.

## 2. Anti-slop rules

These are the habits that make generated interfaces look generated. Treat every one as a bug.

**The specificity test.** For every element, ask: could this be pasted into any other SaaS dashboard unchanged? If yes, redo it using this product's own content: leads, intake months, halls, deposits, CAS, visa, heat.

**Visual**
- No gradient text. No gradient borders. No glowing halos or neon outer glows on cards or text.
- No glassmorphism, no blurred translucent panels, no aurora or mesh-gradient backgrounds.
- No purple or violet anywhere. No single neon accent on a dark background (no acid green, no electric cyan).
- No sparkle, magic-wand or "AI" icons. No "AI-powered" or "Smart" badges. Nothing in the interface says it was made by a model.
- No emoji as icons or markers. Draw icons as inline SVG.
- No icon-in-a-circle above a title and a blurb. No three-column feature-card grids.
- No identical rounded cards repeated down the page. Rows are ruled lines. Radius is 2px on rows and inputs, 10px on the drawer and panels, nothing larger.
- No soft drop shadow under everything. On dark, depth comes from surface lightness and hairlines, not shadow.
- No centred hero, no big empty welcome banner, no avatar-and-bell top bar for decoration.
- No decorative charts or sparklines that show no real data.
- No pill-shaped everything. Pills are for bucket labels only.

**Copy**
- No marketing verbs: unlock, elevate, supercharge, seamless, streamline, empower, leverage, effortless.
- No "Welcome back", no exclamation marks, no "Oops!", no "Something went wrong". Say what failed and what to do: "Could not reach the database. Check your connection and retry."
- No em-dash asides and no "it's not X, it's Y" phrasing in any label, tooltip or empty state.
- Buttons say exactly what they do: "Send message", "Copy message", "Move to Offer".
- Use the product's own words: intake, halls, deposit, CAS, visa granted, shortlist, move-in.
- No invented testimonials, fake metrics or made-up company names. The 15 seed leads are the only content.

**Code**
- No comments that narrate the obvious ("// initialize the app"), no banner comments, no TODO lists left behind.
- No console.log left in, no dead code, no unused CSS.
- No `!important` except inside the reduced-motion block.
- Magic numbers belong in `RULES` (scoring) or in the CSS tokens. Names are plain and consistent.

**Behaviour**
- No confetti, no bouncing buttons, no parallax, no cursor trails, no looping decoration.
- The only looping animations allowed: the radar sweep and the wordmark heartbeat. Everything else plays once, in response to a real change.
- No fake "thinking" states. The reading state appears only while a real request is running.
- No animation that restarts on every poll (see section 8).

## 3. Layout

Asymmetric, three zones. Not a centred column.

```
┌───────────────┬──────────────────────────────────────────┬──────────────┐
│ LEFT RAIL     │ MAIN                                     │ DRAWER       │
│ 280px         │ Board (ranked ruled list)  or  Radar     │ 420px        │
│               │                                          │ slides over  │
│ wordmark      │ Pipeline temperature bar                 │ main from    │
│ Board | Radar │ ─────────────────────────────            │ the right    │
│ bucket filter │ rows ...                                 │ on row click │
│ Live signal   │                                          │ (lead detail)│
│ panel         │                                          │              │
└───────────────┴──────────────────────────────────────────┴──────────────┘
```

- The **Live signal panel** lives in the left rail, always visible on desktop, so the viewer sees a message go in and the main area react without switching screens.
- The detail **drawer overlays** the main area. It does not push or resize it.
- Under 900px: the rail collapses into a top bar with a button that opens the signal panel as a bottom sheet. The Board is the default, and Radar is hidden below 700px.
- Side gutter at least 16px at every width. The page body never scrolls sideways.

## 4. Design tokens (dark only)

Define these once in `:root` and style everything through them. Set `color-scheme: dark` on `:root`, an explicit `background: var(--bg)` on `body`, and `<meta name="theme-color" content="#0A0F16">`. Do not write any light-theme or media-query colour overrides.

```css
:root {
  color-scheme: dark;

  /* chrome: deep ink, biased blue. Not pure black, not pure white. */
  --bg:      #0A0F16;
  --surface: #111823;   /* rail, drawer, signal panel */
  --raised:  #172131;   /* hover, popovers, toast */
  --ink:     #E6EBF2;   /* main text */
  --muted:   #8C99AC;   /* secondary text, at least 4.5:1 on --bg */
  --line:    #1F2A3A;   /* hairlines and rings */

  /* the thermal scale: the only colours with meaning */
  --hot:  #FF5A3C;   /* High */
  --warm: #F0A82A;   /* Medium */
  --cool: #4F9BE0;   /* Potential */
  --cold: #8592A5;   /* Low */

  --font-display: "Bricolage Grotesque", "Segoe UI", system-ui, sans-serif;
  --font-body:    "Instrument Sans", "Segoe UI", system-ui, sans-serif;
  --font-mono:    "IBM Plex Mono", ui-monospace, Consolas, monospace;

  --r-tight: 2px;     /* rows, inputs */
  --r-panel: 10px;    /* drawer, toast, signal panel */
  --r-pill: 999px;    /* bucket pills only */

  --ease-out:    cubic-bezier(.2, .8, .2, 1);
  --ease-spring: cubic-bezier(.3, 1.35, .5, 1);
  --t-fast: 140ms;
  --t-base: 260ms;
  --t-slow: 520ms;
}
```

**Working in dark**
- **Depth** comes from lightness steps (`--bg`, `--surface`, `--raised`) and 1px `--line` borders, not shadows.
- **Glow is functional only.** The only glows allowed are the ping ring and the heat marker, because they signal a live change. Nothing else glows.
- **Selection, scrollbars and controls** are dark too: `::selection { background: color-mix(in srgb, var(--hot) 35%, transparent) }`, `scrollbar-color: var(--line) transparent`, and inputs and selects styled with `--surface` and `--line`.
- **Text** is `--ink` or `--muted`. Never pure `#FFFFFF` and never body text below 4.5:1 contrast.
- **Focus ring:** 2px, `--ink`, 2px offset, on every control.
- **Gradients** are allowed only where they carry data: the heat strip and the radar sweep. Keep sweep opacity low so it does not band on dark.

Load fonts with one Google Fonts stylesheet: Bricolage Grotesque (display), Instrument Sans (body), IBM Plex Mono (data). Keep the stack fallbacks. Use `font-variant-numeric: tabular-nums` on every score, count, time and phone number.

**Type scale:** 12 / 13 / 15 / 18 / 24 / 40 / 64. Big numbers (pipeline counts) use the display face at 64. Scores, times, phones and field values use mono. Body text stays under 65 characters wide.

**Bucket pills** carry a text label as well as colour. Background is the bucket colour mixed 16% into `--surface`, text is the bucket colour mixed 25% with `--ink`, plus a 6px solid dot in the pure bucket colour. Check contrast is at least 4.5:1.

**Texture:** a very faint concentric-ring pattern (circles in `--line`, about 5% opacity) behind the left rail wordmark and behind the empty state. Nothing else is textured.

## 5. Components

**Wordmark.** "Intent Radar" in the display face, with a small SVG glyph: three concentric arcs and a dot. The outer arc slowly pulses (opacity 0.4 to 1, 3s) as a heartbeat while polling is healthy, and goes still and grey if Supabase is unreachable.

**Pipeline temperature bar (top of main).** One horizontal bar split into four segments, widths proportional to the bucket counts, coloured cold to hot from left to right. Under it, four big numerals (High, Medium, Potential, Low) separated by hairlines, not boxed. Each numeral is also a filter button. Segments animate their width and numerals roll when counts change.

**Board row (ruled, not carded).** Hairline between rows. Columns: bucket dot and pill, name and course, score in mono with a heat strip, three reason chips, flags, last activity, owner, next action.

**Heat strip** (replaces a plain progress bar). A thin 6px strip showing a gradient from `--cold` to `--cool` to `--warm` to `--hot`, with a small `--ink` marker at the score position. The marker slides when the score changes. This is the product's recognisable detail.

**Reason chips.** Small, 2px radius, mono for the points ("+35"), body font for the label. Negative points use `--cold`, not red, so red keeps meaning hot.

**Source icons** (inline SVG, 1.5px stroke, 16px): web is a cursor, call is a handset, WhatsApp is a speech bubble with a tail (do not copy any logo), CRM is a tag. Each source has a fixed position in the timeline's left gutter.

**Stage rail** (in the drawer header). Five nodes joined by a line: new, applied, offer, deposit, visa. Nodes up to the current stage are filled `--ink`, and the current node has a ring pulse. Beside it a phase chip: "Browsing", "Committing" or "Scrambling", with the multiplier ("×1.2"). This is the Task 1 journey made visible.

**Toast.** Bottom-left of main, 10px radius, `--raised` background, a ping dot in the bucket colour: "Karan Malhotra moved Medium to High". Stays 4 seconds, `aria-live="polite"`.

**Empty and error states.** Empty: a radar with no blips and one plain line of text. Error: the same radar greyed, a message that says what failed, and a Retry button.

## 6. Motion system

Animate **only `transform` and `opacity`** (plus `clip-path` for reveals). Never animate `top`, `left`, `width` or `height` on layout elements. Use the Web Animations API (`el.animate`) for anything driven by data changes, and CSS keyframes for ambient loops.

| Moment | Effect | Duration |
|---|---|---|
| First load | Rows rise 8px and fade in, staggered 25ms apart, capped at 12 rows. They start from visible resting state: use `animation-fill-mode: backwards` | 320ms each |
| Row hover | A tint wipes in from the left edge (`transform: scaleX(0 to 1)`, origin left) and the name shifts 2px right | 140ms |
| Score change | Number counts up or down (tween), heat marker slides, a small delta chip ("+45") floats up 12px and fades | 600ms |
| Reorder | **FLIP**: rows slide from old to new position | 450ms, `--ease-out` |
| Bucket change | Row gets a bucket-coloured left-edge flash that fades over 1.6s, the pill morphs colour, the toast enters | 1.6s |
| Pipeline numerals | Digits roll vertically (odometer) when a count changes | 360ms |
| Drawer open | Slides in from the right (`translateX(24px to 0)` plus fade), then its sections stagger in 40ms apart | 320ms |
| Timeline | The vertical line grows downward (`scaleY`, origin top), nodes pop in (`scale(.6 to 1)`) staggered 40ms | 500ms |
| Score breakdown | Segment bars grow from the left in order, each 60ms after the last | 450ms |
| Copy button | Label morphs to "Copied" and a check mark draws itself (`stroke-dashoffset`) | 400ms |
| Signal ping | A ring expands from the affected lead (`scale 1 to 2.6`, opacity .6 to 0) | 900ms |
| Reading a message | Send button becomes "Reading message", a thin scan line sweeps across the textarea | until the reply arrives |
| Fields understood | Extracted fields appear as chips, one by one, 80ms apart ("Move-in within 60 days", "Budget £800", "Parent") | 80ms stagger |
| Skeleton | Dark grey bars with a slow shimmer while the first load is pending | loop |

**Easing:** default `--ease-out`. Anything that should feel like it lands (blip arriving at a ring, chip popping in) uses `--ease-spring`. Nothing bounces more than one overshoot.

**Reduced motion.** Respect `prefers-reduced-motion: reduce`. In that mode: no sweep, no pings, no count-up, no FLIP, no stagger. State changes still show through a static colour flash on the row and the toast. Put this at the end of the CSS:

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

Ping and sweep:

```css
.ping { position: relative; }
.ping::after {
  content: ""; position: absolute; inset: 0; border-radius: 50%;
  border: 2px solid var(--c); animation: ping 900ms var(--ease-out) 1 forwards;
}
@keyframes ping { from { transform: scale(1); opacity: .6 } to { transform: scale(2.6); opacity: 0 } }

.sweep {
  position: absolute; inset: 0; border-radius: 50%; pointer-events: none;
  background: conic-gradient(from 0deg, transparent 0 300deg, color-mix(in srgb, var(--ink) 10%, transparent) 360deg);
  animation: spin 8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg) } }
```

## 7. The Radar view

An SVG, `viewBox="0 0 800 800"`, scaling to its container, centre `(400, 400)`, sitting on `--bg`.

**Rings, hottest at the centre**

| Bucket | Band centre radius | Ring colour |
|---|---|---|
| High | 110 | `--hot` |
| Medium | 200 | `--warm` |
| Potential | 290 | `--cool` |
| Low | 365 | `--cold` |

- Draw each ring as a thin circle at the outer edge of its band, stroked in its bucket colour at about 35% opacity, with a label on the top axis ("HIGH", "MEDIUM", "POTENTIAL", "LOW") in mono, 11px, letter-spaced. Draw 8 faint spokes in `--line`. The centre carries a small label "BOOKING".
- **Blip** = a circle, radius 17, ring stroke 2px in the bucket colour, fill the bucket colour at 18% over `--bg`, with the lead's initials in mono 11px in `--ink`. Set `transform-box: fill-box; transform-origin: center` on anything you scale.
- **Position.** Radius: inside the bucket's band, a higher score sits closer to the centre (map the score range of that bucket onto the band width, about ±40px around the band centre). Angle: spread blips with the golden angle (137.5 degrees) in order of score, offset per bucket. If two blips are closer than 44px, nudge the later one along the ring until clear.
- **Sweep.** A `.sweep` layer clipped to the outer circle, rotating over 8 seconds. Each blip glints as the sweep passes: give each blip the CSS variable `--angle` (its angle in degrees, clockwise from the top) and use the animation below.

```css
.blip { opacity: .88; animation: glint 8s linear infinite; animation-delay: calc(var(--angle) / 360 * 8s); }
@keyframes glint { 0% { opacity: 1; transform: scale(1.25) } 10% { opacity: .88; transform: scale(1) } 100% { opacity: .88; transform: scale(1) } }
```

- **Hover:** the blip scales to 1.2 and a small label card appears next to it (name, score, top reason). **Click:** opens the same drawer as the Board.
- **When a signal arrives** for a lead: the blip gets the ping ring. If its bucket changed, it travels to its new position along a straight path in 700ms using `--ease-spring`, and a thin trail line in the bucket colour draws from old to new (`stroke-dashoffset`) and fades over 1.2s. The toast enters as the blip lands.
- **Selected lead:** its blip gets a permanent soft outer ring, and the rest dim to 55% opacity.
- Never rebuild the SVG on poll. Update blip positions by key.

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
| 2 | Pipeline temperature bar, ruled rows, heat strip, pills and chips, first-load stagger, row hover, count-up, FLIP reorder, skeleton |
| 3 | Drawer slide, timeline draw, breakdown bars, stage rail with phase chip, copy-button morph |
| 4 | Signal ping, bucket-change flash and toast, delta chip, "reading message" state, fields-understood chips |
| 5 | The reading state runs against the real n8n call, with the visible "built-in reader" notice on fallback |
| 6 | **Radar view**, sweep and glints, blip travel with trail, reduced-motion pass, slop check, final polish |

**If time runs short, cut in this order** (first item first): Radar sweep glints, then blip trails, then the odometer, then timeline draw. Never cut: keyed updates, the heat strip, the bucket-change flash plus toast, the fields-understood chips, and reduced-motion support. Those carry the demo.

## 10. Slop check before every phase report

Before telling the owner a phase is done, go through this list against the running page. If any answer is no, fix it first.

1. Is every colour on screen either neutral chrome or a thermal colour that means a bucket?
2. Is there any gradient that does not carry data?
3. Is there any glow, blur, shadow or emoji that is not listed as allowed?
4. Does every label, button and message use the product's own words, with no marketing verbs or filler?
5. Does an update with no data change do nothing visible?
6. Are all contrast ratios at least 4.5:1 for text?
7. Would any element look identical in a different product's dashboard? If so, replace it.
8. Does it still work with reduced motion on?

## 11. Demo moments to design for

1. **Open on the Board.** The pipeline bar settles and rows rise in. The viewer sees the temperature at a glance.
2. **Click a High lead.** The drawer slides in, the stage rail lights up to "Scrambling ×1.2", the breakdown bars grow. This is "why it is High", visible.
3. **Switch to Radar.** Blips glint as the sweep passes.
4. **Send a message in the signal panel** such as "Jan se room chahiye, budget 800". The scan line runs, the understood fields pop in one by one, then the lead's blip pings and travels one ring inward while the toast says it moved.
5. **Switch back to Board.** The same lead has slid up the list and its heat marker has moved.

Everything in this file serves those five beats.
