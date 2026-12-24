# Intent Radar: 3-minute demo

Before you start: reset the data (see "If something breaks"), open the site, and make the window at least 1280px wide. The board loads with **5 High, 4 Medium, 2 Potential, 4 Low**. The signal console is the strip at the bottom; **S** opens it and **Esc** closes it.

The numbers below assume the data was just reset. Gemini can read a message slightly differently from run to run, so a score may differ by a few points.

## (a) The board and the pipeline bar (30 s)

1. Point at the green stat strip: the bucket bar and the four big numbers under it.
2. Point at the first rows: Aarav Nair, Priya Deshmukh, Vikram Singh and Zoya Khan at 100, then Karan Malhotra at 93. Priya, Zoya and Karan already have a "Booked" tag.

Say: "Every lead is scored from what they did on the site, what they said on WhatsApp or a call, and where they are in the CRM. 5 are hot and 3 of those have already booked, 4 are interested, 2 are worth nurturing and 4 are cold. Each row tells the agent why, and what to do next."

## (b) Why this score: Aarav Nair (40 s)

1. Click **Aarav Nair**. The drawer opens.
2. Point at the stage rail: **SCRAMBLING · ×1.2**, visa granted.
3. Scroll to **Why this score**: Saved a room ×2 +20, Started an enquiry +20, Moving in within 60 days +20, Asked about price or availability +15, Viewed prices +10, Shared university, city and budget +10, then Stage multiplier ×1.2 +19, Came from the website +10 and Visa granted +35.
4. Point at TOTAL **100** and the note "Raw total 159, held to the 0 to 100 range."
5. Point at **Next best action**, "Call within 15 minutes", and the message ready to copy.
6. Press **Esc**.

Say: "Nothing is a black box. Every point comes from one rule, and a visa-granted student counts 1.2 times more because they are moving now."

## (c) Switch to Radar (15 s)

1. Click **RADAR** in the header, under the live indicator.

Say: "Same data, as a radar. The closer to the middle, the hotter the lead. The coral blips in the middle are the ones to call today."

## (d) A message from Neha (25 s)

1. Press **S**. Lead: **Neha Reddy**. Source: **WhatsApp**.
2. Click **Try: visa approved**, which fills: "Is the room still available? I need to move in within 3 weeks, my visa just got approved."
3. Press **Send**. Wait about 5 seconds while Gemini reads it.
4. Point at the read-out: **READ BY: GEMINI**, `asked_housing yes`, `move_in_days 21`, `visa_status granted`.
5. Point at her blip moving inward to Medium, and the toast top right: **score 31 → 46**.

Say: "Gemini turned a casual message into fields, and the score moved on its own. No one typed anything into the CRM."

## (e) Vikram books elsewhere (20 s)

1. Lead: **Vikram Singh**. Click **Try: booked elsewhere**: "Thanks but I've already booked a place elsewhere."
2. Press **Send**.
3. Watch the blip travel from the High ring to the outer Low ring with a coral trail, and the label **HIGH → LOW**. The toast says **score 100 → 0**, Low. The centre count drops from 5 to 4.

Say: "Losing a lead matters too. They drop out of the call list immediately, so nobody wastes a call."

## (f) A brand-new number (25 s)

1. Lead: **New lead…**. Name: **Test Student**. Phone: **+919812345678**.
2. Click **Try: offer and budget**: "Hi, I got my offer from King's College London for September. Do you have any rooms under £200 a week near campus? My dad is asking about the deposit."
3. Press **Send**.
4. Point at the read-out: university King's College London, city London, a monthly budget of about £865, parent yes, intake Sep 2027. A new blip pings into the Potential ring (score about 21), and the toast says **new lead**.

Say: "A first message from a stranger becomes a scored lead with a budget and a university, and it is assigned to an owner straight away."

## (g) A stage change (25 s)

1. Click **BOARD**, then click **Ananya Rao** (42, Medium).
2. In the drawer's **Stage** rail, click **Visa granted**.
3. Watch her score count from 42 to **99**, the phase change to **SCRAMBLING · ×1.2**, and her row move into the High group behind the drawer.

Say: "CRM stage changes the weight of everything she did before. The same behaviour counts more once her visa is granted."

## Demo site: a student's visit, live (3 minutes)

Set up: the board (http://localhost:8000/) on the left half of the screen, StayNear (http://localhost:8000/demo-site/) on the right. On StayNear, press **D** to open the presenter view, then click "Reset demo visitor" so you start clean. Use a phone number that is not in the database yet, for example +447700900123.

1. **Signed out, nothing is tracked (20 s).** Point to the banner: "Sign in so StayNear can track your activity." Browse a city. The board does not change.
2. **Sign in (25 s).** Sign in with a name and the new number. A new lead appears on the board within a few seconds as stage "new", with an owner already assigned. The presenter view shows score 0.
3. **Browse like a student (50 s).** Open two properties, save one, open its price breakdown, then open "Enquire" and close it. Each action adds one web event, and the presenter view moves within 4 seconds: viewed listings, saved a room, viewed prices, started an enquiry. Click save twice quickly or reopen the same property: the score does not move, because each action counts once per property.
4. **Send the enquiry (45 s).** Open "Enquire" again and send "I need a room within a week". The thank-you screen says "Read by Gemini". Within 4 seconds the presenter view shows **High** with the flag **urgent move-in** and the next action "Call within 15 minutes". On the board the same lead jumps into High.
5. **Close the loop (40 s).** Open the lead on the board. The drawer shows the same reasons and the WhatsApp message Gemini read. That is the whole story: a student's clicks and one message, turned into who to call first.

If n8n is down, step 4 says "Read by the built-in reader (n8n unavailable)". The score and the urgent move-in flag are the same, because the local rules read the same fields.

## If something breaks

- **The read-out says LOCAL RULES (webhook unavailable).** n8n did not answer within 10 seconds, so the page read the message with its built-in keyword rules and saved it itself. The demo still works. Say so, and carry on.
- **The live indicator says STALE.** The page cannot reach Supabase. It keeps showing the last good data. Check the connection and press **Retry**.
- **Something looks stuck.** Reload the page (Ctrl+R). Everything lives in Supabase, so a reload loses nothing. Add `#view=radar` to the address to come back to the radar.
- **Reset the data after a rehearsal.** Every send and stage click writes real rows. Open the Supabase dashboard, go to **SQL Editor**, paste `supabase/demo-reset.sql`, and run it. This brings back the 15 leads and 69 events and removes everything else.
