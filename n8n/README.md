# n8n workflow: Intent Radar intake

This workflow reads WhatsApp messages and call notes with Gemini, then saves the lead and the event in Supabase. The page calls it from the signal console when `N8N_WEBHOOK_URL` is set in `js/config.js`.

Production URL: `https://intenttradar.app.n8n.cloud/webhook/intent-radar-intake`. The workflow must be **active**, or the production URL does not answer.

The workflow is in this folder as `intent-radar-intake.json`. That file is the source of truth. This README describes it in words.

## Import it

1. `supabase/part1.sql` must have run in the Supabase project first. Stages move automatically once `supabase/auto-stage.sql` has run too; the order of that file and this import does not matter.
2. Open the workflow in n8n, delete its nodes, then choose **⋯ → Import from File** and pick `intent-radar-intake.json`.
3. Open **Message a model** and select your Gemini credential.
4. Save, and turn the workflow on.

## Contract

**Request** from the page: `POST`, header `Content-Type: application/json`.

```json
{ "request_id": "0b1c...", "phone": "+919800000002", "name": "Priya Deshmukh", "source": "whatsapp", "text": "Is the room still available? I need to move in within 3 weeks, my visa just got approved." }
```

- `source` is `"whatsapp"` or `"call"`.
- `request_id` is one per message. Sending it again saves nothing twice and returns the first answer.
- `email`, `owner`, `visitor_id`, `lead_source`, `partner_id`, `referrer_phone` and `utm` are optional and passed on unchanged.
- `name` fills an empty name and never replaces one.

**Response** (the Respond to Webhook node, JSON, within 10 seconds):

```json
{
  "ok": true,
  "event_id": 143,
  "lead_phone": "+919800000002",
  "duplicate": false,
  "read": true,
  "fields": {
    "asked_housing": true, "move_in_days": 21, "university": null, "city": null, "budget_gbp": null,
    "parent": false, "objection": null, "status": "active", "intake": null, "visa_status": "granted", "stage_claim": "visa_granted"
  }
}
```

`fields` has all eleven keys, with the types in `ARCHITECTURE.md` section 5. If Gemini failed, `read` is false and `fields` is empty, but the message is saved. `budget_gbp` is a monthly amount in pounds.

When `ok` is true, n8n has already written the lead and the event, so the page only reloads its data and the read-out says `READ BY: GEMINI`. If the call fails, returns `ok: false`, or takes more than 10 seconds, the page reads the message with its local keyword rules and saves it itself with the same `request_id` (`READ BY: LOCAL RULES (webhook unavailable)`).

## The nodes

1. **Webhook.** Method POST, path `intent-radar-intake`, respond "Using Respond to Webhook node", allowed origins `*`.
2. **Save raw.** Stores the message in `intake_raw` before anything can fail.
3. **Message a model.** Gemini with the extraction prompt. It is given today's date and asked for JSON only.
4. **Build payload.** A Code node. It parses the reply, cleans the eleven fields and picks an owner for a new lead.
5. **Call intake_touch.** Saves the lead and the event together through the database function.
6. **Respond to Webhook.** Returns the function's answer with `read` and `fields`.

If the call to `intake_touch` itself fails, **Mark raw failed** notes it in `intake_raw` and **Respond error** returns `{ "ok": false }`, so the page saves the message itself.

The Supabase requests send `apikey: <publishable key>` and `Content-Type: application/json`.

## Keys

- The Gemini key lives in an n8n credential (`Gemini intent radar`), never in this repository.
- The Supabase requests use the **publishable** key, which is browser-safe. Never use the secret or service_role key, in n8n or here.
- Before committing the exported JSON, check that it holds no credential values. n8n exports credential references by name, not the keys themselves.
