# Intent Radar: 3-minute demo

Before you start: reset the data (see "If something breaks"), open the site, and make the window at least 1280px wide. The board loads with **4 High, 3 Medium, 4 Potential, 4 Low**. The signal console is the strip at the bottom; **S** opens it and **Esc** closes it.

The numbers below assume the seed data was just loaded. Gemini can read a message slightly differently from run to run, so a score may differ by a few points.

## (a) The board and the pipeline bar (30 s)

1. Point at the lime bar and the four big numbers under it.
2. Point at the first rows: Aarav Nair 100, Priya Deshmukh 95, Vikram Singh 80, Zoya Khan 77.

Say: "Every lead is scored from what they did on the site, what they said on WhatsApp or a call, and where they are in the CRM. 4 are ready to call now, 3 need a shortlist, 4 are worth nurturing and 4 are cold. Each row tells the agent why, and what to do next."

## (b) Why this score: Aarav Nair (40 s)

1. Click **Aarav Nair**. The drawer opens.
2. Point at the stage rail: **SCRAMBLING · ×1.2**, visa granted.
3. Scroll to **Why this score**: Saved a room ×2 +20, Started an enquiry +20, Moving in within 60 days +20, Asked about price or availability +15, Viewed prices +10, Shared university, city and budget +10, then Stage multiplier ×1.2 +19 and Visa granted +35.
4. Point at TOTAL **100** and the note "Raw total 149, held to the 0 to 100 range."
5. Point at **Next best action**, "Call within 2 hours", and the message ready to copy.
6. Press **Esc**.

Say: "Nothing is a black box. Every point comes from one rule, and a visa-granted student counts 1.2 times more because they are moving now."

## (c) Switch to Radar (15 s)

1. Click **RADAR** in the header, under the live indicator.

Say: "Same data, as a radar. The closer to the middle, the hotter the lead. The four lime blips are the ones to call today."

## (d) A message from Priya (25 s)

1. Press **S**. Lead: **Priya Deshmukh**. Source: **WhatsApp**.
2. Click **Try: visa approved**, which fills: "Is the room still available? I need to move in within 3 weeks, my visa just got approved."
3. Press **Send**. Wait about 5 seconds while Gemini reads it.
4. Point at the read-out: **READ BY: GEMINI**, `asked_housing yes`, `move_in_days 21`, `visa_status granted`.
5. Point at her blip moving inward, and the toast top right: **score 95 → 100**.

Say: "Gemini turned a casual message into fields, and the score moved on its own. No one typed anything into the CRM."

## (e) Zoya books elsewhere (20 s)

1. Lead: **Zoya Khan**. Click **Try: booked elsewhere**: "Thanks but I've already booked a place elsewhere."
2. Press **Send**.
3. Watch her blip travel from the High ring to the outer Low ring with a lime trail, and the label **HIGH → LOW**. The toast says **score 77 → 29**, Low. The centre count drops from 4 to 3.

Say: "Losing a lead matters too. She drops out of the call list immediately, so nobody wastes a call."

## (f) A brand-new number (25 s)

1. Lead: **New number…**. Name: **Test Student**. Phone: **+919812345678**.
2. Click **Try: offer and budget**: "Hi, I got my offer from King's College London for September. Do you have any rooms under £200 a week near campus? My dad is asking about the deposit."
3. Press **Send**.
4. Point at the read-out: university King's College London, city London, a monthly budget of about £865, parent yes, intake Sep 2027. A new blip pings into the Potential ring (score about 21), and the toast says **new lead**.

Say: "A first message from a stranger becomes a scored lead with a budget and a university, and it is assigned to an owner straight away."

## (g) A stage change (25 s)

1. Click **BOARD**, then click **Ananya Rao** (32, Potential).
2. In the drawer's **Stage** rail, click **Visa granted**.
3. Watch her score count from 32 to **89**, the phase change to **SCRAMBLING · ×1.2**, and her row move into the High group behind the drawer.

Say: "CRM stage changes the weight of everything she did before. The same behaviour counts more once her visa is granted."

## If something breaks

- **The read-out says LOCAL RULES (webhook unavailable).** n8n did not answer within 10 seconds, so the page read the message with its built-in keyword rules and saved it itself. The demo still works. Say so, and carry on.
- **The live indicator says STALE.** The page cannot reach Supabase. It keeps showing the last good data. Check the connection and press **Retry**.
- **Something looks stuck.** Reload the page (Ctrl+R). Everything lives in Supabase, so a reload loses nothing. Add `#view=radar` to the address to come back to the radar.
- **Reset the data after a rehearsal.** Every send and stage click writes real rows. Open the Supabase dashboard, go to **SQL Editor**, paste `supabase/seed.sql`, and run it. This brings back the 15 leads and 69 events and removes Test Student.
