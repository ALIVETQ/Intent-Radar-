# n8n workflow: Intent Radar intake

This workflow reads WhatsApp messages and call notes with Gemini, then saves the lead and the event in Supabase. The page calls it from the signal console when `N8N_WEBHOOK_URL` is set in `js/config.js`.

Production URL: `https://tanishq11.app.n8n.cloud/webhook/intent-radar-intake`. The workflow must be **active**, or the production URL does not answer.

The exported workflow goes in this folder as `intent-radar-intake.json`. That file is the source of truth. This README describes it in words.

## Contract

**Request** from the page: `POST`, header `Content-Type: application/json`.

```json
{ "phone": "+919800000002", "name": "Priya Deshmukh", "source": "whatsapp", "text": "Is the room still available? I need to move in within 3 weeks, my visa just got approved." }
```

- `source` is `"whatsapp"` or `"call"`.
- `name` is used only when the phone number is new.

**Response** (the Respond to Webhook node, JSON, within 10 seconds):

```json
{
  "ok": true,
  "event_id": 143,
  "fields": {
    "asked_housing": true, "move_in_days": 21, "university": null, "city": null, "budget_gbp": null,
    "parent": false, "objection": null, "status": "active", "intake": null, "visa_status": "granted"
  }
}
```

`fields` always has all ten keys, with the types in `ARCHITECTURE.md` section 5. `budget_gbp` is a monthly amount in pounds.

When `ok` is true, n8n has already written the lead and the event, so the page only reloads its data and the read-out says `READ BY: GEMINI`. If the call fails, returns `ok: false`, or takes more than 10 seconds, the page reads the message with its local keyword rules and writes the event itself (`READ BY: LOCAL RULES (webhook unavailable)`).

## The six nodes

1. **Webhook.** Method POST, path `intent-radar-intake`, respond "Using Respond to Webhook node". Under options, allowed origins `*`, so the browser's CORS check passes.
2. **Message a model.** Gemini (a Flash model) with the extraction prompt from `ARCHITECTURE.md` section 10. It is given today's date so that relative dates become a number of days, and it is asked for JSON only.
3. **Build payload.** A Code node. It parses the model's reply, fills any missing key with its default, makes `move_in_days` and `budget_gbp` integers or null, and forces `status` to `active`, `booked_elsewhere` or `not_interested`. It also prepares the lead and event bodies for the next two nodes.
4. **Save lead.** HTTP Request: `POST {SUPABASE_URL}/rest/v1/leads?on_conflict=phone` with `Prefer: resolution=ignore-duplicates`, so an existing lead is left alone and a new phone number creates one.
5. **Save event.** HTTP Request: `POST {SUPABASE_URL}/rest/v1/events` with `lead_phone`, `source`, `type` (`message` for WhatsApp, `call_note` for a call), `text` and `fields`, and `Prefer: return=representation`, so the new row's `id` comes back as `event_id`.
6. **Respond to Webhook.** Returns `{ ok, event_id, fields }` as JSON.

Both Supabase requests send `apikey: <publishable key>` and `Content-Type: application/json`.

## Keys

- The Gemini key lives in an n8n credential (`Gemini intent radar`), never in this repository.
- The Supabase requests use the **publishable** key, which is browser-safe. Never use the secret or service_role key, in n8n or here.
- Before committing the exported JSON, check that it holds no credential values. n8n exports credential references by name, not the keys themselves.
