-- Intent Radar, Part 1: clean intake.
-- Paste into the Supabase SQL Editor and run once. Running it again is safe and changes nothing.
--
-- Additive only: it adds columns, tables and functions. It never drops, renames or deletes anything,
-- so the live site and the live n8n workflow keep working on the same database.
--
-- Row-level security is OPEN here, like the existing demo tables: anyone with the page can read and
-- write these tables, including partner contacts and raw messages. FAKE DATA ONLY.

begin;

-- If a live request holds a table, give up after 5 seconds instead of blocking the site. Then run it again.
set local lock_timeout = '5s';


-- 1. Partners ---------------------------------------------------------------------------------------

create table if not exists public.partners (
  id text primary key check (id ~ '^[a-z0-9-]+$'),   -- used in links: ?partner=<id>
  name text not null,
  type text not null check (type in ('counsellor', 'platform', 'ambassador')),
  phone text,
  email text,
  created_at timestamptz not null default now()
);

-- Fictional. The phones are from the UK range reserved for drama, the emails use example.com.
insert into public.partners (id, name, type, phone, email) values
  ('lantern-advisors', 'Lantern Study Advisors', 'counsellor', '+447700900101', 'hello@lantern-advisors.example.com'),
  ('campuskite',       'CampusKite',             'platform',   '+447700900102', 'partners@campuskite.example.com'),
  ('mira-ambassador',  'Mira Sol',               'ambassador', '+447700900103', 'mira.sol@example.com')
on conflict (id) do nothing;


-- 2. New columns on the existing tables -------------------------------------------------------------

alter table public.leads
  add column if not exists email text,
  add column if not exists lead_source text not null default 'unknown'
    constraint leads_lead_source_check
    check (lead_source in ('search', 'paid', 'counsellor', 'platform', 'referral', 'ambassador', 'direct', 'unknown')),
  add column if not exists latest_source text
    constraint leads_latest_source_check
    check (latest_source in ('search', 'paid', 'counsellor', 'platform', 'referral', 'ambassador', 'direct', 'unknown')),
  add column if not exists partner_id text references public.partners (id),
  add column if not exists referrer_phone text,
  add column if not exists utm jsonb,
  add column if not exists needs_review boolean not null default false,
  add column if not exists review_reason text;

-- events.source is unchanged: it is the medium (web, whatsapp, call, crm).
-- visitor_id already exists in the live database but is missing from schema.sql.
alter table public.events
  add column if not exists visitor_id text,
  add column if not exists request_id text,
  add column if not exists lead_source text
    constraint events_lead_source_check
    check (lead_source in ('search', 'paid', 'counsellor', 'platform', 'referral', 'ambassador', 'direct', 'unknown')),
  add column if not exists partner_id text references public.partners (id);

-- Unique when present: a unique index allows any number of nulls, so old rows are fine.
create unique index if not exists events_request_id_key on public.events (request_id);


-- 3. Lead identities and raw intake -----------------------------------------------------------------

-- Every phone and email known for a lead. Deleting a lead deletes its identities.
create table if not exists public.lead_identities (
  kind text not null check (kind in ('phone', 'email')),
  value text not null,
  lead_phone text not null references public.leads (phone) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (kind, value)
);
create index if not exists lead_identities_lead_phone_idx on public.lead_identities (lead_phone);

-- One row per request. result is what intake_touch returned, so a repeat gets the same answer.
create table if not exists public.intake_raw (
  id bigint generated always as identity primary key,
  request_id text not null unique,
  payload jsonb not null default '{}',
  status text not null default 'received' check (status in ('received', 'processed', 'failed')),
  error text,
  result jsonb,
  created_at timestamptz not null default now()
);


-- 4. Normalising ------------------------------------------------------------------------------------

-- "+" and 10 to 15 digits, or null when the number cannot be trusted.
-- "+91 98000-00001", "0091 98000 00001" and "919800000001" all become "+919800000001".
-- A number with no country code ("098000 00001", "9800000001") gives null: guessing one could match the wrong person.
create or replace function public.intake_phone(raw text) returns text
language sql immutable
set search_path = ''
as $$
  select case
    when n.digits !~ '^[0-9]{10,15}$' then null
    when n.has_plus then '+' || n.digits
    when n.digits like '0%' or length(n.digits) < 11 then null
    else '+' || n.digits
  end
  from (
    select t.has_plus,
           case when t.has_plus then t.digits else regexp_replace(t.digits, '^00', '') end as digits
    from (
      select btrim(coalesce(raw, '')) like '+%' as has_plus,
             regexp_replace(coalesce(raw, ''), '[^0-9]', '', 'g') as digits
    ) t
  ) n
$$;

-- Trimmed and lower case, or null when it does not look like an email.
create or replace function public.intake_email(raw text) returns text
language sql immutable
set search_path = ''
as $$
  select case when e.v ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then e.v end
  from (select lower(btrim(coalesce(raw, ''))) as v) e
$$;


-- 5. The one intake function ------------------------------------------------------------------------
--
-- POST /rest/v1/rpc/intake_touch  with body  {"payload": { ... }}
--
-- Payload keys, all optional unless noted:
--   request_id      one per action; send the SAME id when retrying (made up here if missing)
--   phone, email    the student's contacts
--   visitor_id      anonymous browser ID; its earlier events are linked once a contact is known
--   name, owner     used for a new lead
--   source          web, whatsapp, call or crm (required when there is an event)
--   type, text, fields   the event; with no type and no text, only the lead is saved (a sign-in)
--   lead_source, partner_id, referrer_phone, utm   where the student came from
--
-- Returns {ok: true, request_id, lead_phone, event_id, is_new, matched_by, needs_review, merged_events, duplicate}
--   matched_by is phone, email, new or anonymous. lead_phone is the lead's main phone, which can differ from the one sent.
-- or      {ok: false, request_id, code, error}. The HTTP status is still 200, so callers must check ok.
--   A failure is returned, not raised: raising would also undo the "failed" note in intake_raw.
create or replace function public.intake_touch(payload jsonb) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  p jsonb := coalesce($1, '{}'::jsonb);
  v_request text := coalesce(nullif(btrim(p ->> 'request_id'), ''), gen_random_uuid()::text);
  v_raw public.intake_raw%rowtype;
  v_result jsonb;

  v_medium text := nullif(btrim(p ->> 'source'), '');
  v_type text := nullif(btrim(p ->> 'type'), '');
  v_text text := nullif(p ->> 'text', '');
  v_fields jsonb := case when jsonb_typeof(p -> 'fields') = 'object' then p -> 'fields' else '{}'::jsonb end;
  v_utm jsonb := case when jsonb_typeof(p -> 'utm') = 'object' and p -> 'utm' <> '{}'::jsonb then p -> 'utm' end;
  v_visitor text := nullif(btrim(p ->> 'visitor_id'), '');
  v_phone text := public.intake_phone(p ->> 'phone');
  v_email text := public.intake_email(p ->> 'email');
  v_gave_contact boolean := coalesce(btrim(p ->> 'phone'), '') <> '' or coalesce(btrim(p ->> 'email'), '') <> '';
  v_partner_contact boolean := false;

  v_source text := lower(btrim(coalesce(p ->> 'lead_source', '')));
  v_partner text;
  v_partner_type text;
  v_referrer text := public.intake_phone(p ->> 'referrer_phone');

  v_lead text;
  v_email_lead text;
  v_is_new boolean := false;
  v_matched text;
  v_reason text;
  v_needs_review boolean := false;
  v_event_id bigint;
  v_merged integer := 0;
  v_code text;
  v_error text;
  v_key text;
begin
  -- Two calls with one request_id queue here: the second waits for the first, then sees its result.
  insert into public.intake_raw (request_id, payload) values (v_request, p)
  on conflict (request_id) do nothing;
  select r.* into v_raw from public.intake_raw r where r.request_id = v_request for update;
  if v_raw.status = 'processed' then
    return v_raw.result || jsonb_build_object('duplicate', true);
  end if;

  -- Everything in this inner block is saved together or not at all.
  begin
    if v_type is null and v_text is not null then
      v_type := case v_medium when 'whatsapp' then 'message' when 'call' then 'call_note' end;
    end if;
    if (v_type is not null or v_text is not null)
       and (v_type is null or v_medium is null or v_medium not in ('web', 'whatsapp', 'call', 'crm')) then
      v_code := 'invalid_event';
      v_error := 'An event needs a type and a source of web, whatsapp, call or crm.';
    end if;

    -- A partner's own phone or email never identifies a student.
    if v_phone is not null and exists (select 1 from public.partners x where public.intake_phone(x.phone) = v_phone) then
      v_phone := null;
      v_partner_contact := true;
    end if;
    if v_email is not null and exists (select 1 from public.partners x where public.intake_email(x.email) = v_email) then
      v_email := null;
      v_partner_contact := true;
    end if;

    if v_code is null and v_phone is null and v_email is null then
      if v_partner_contact then
        v_code := 'partner_contact';
        v_error := 'The only contact given belongs to a partner, so no lead was created.';
      elsif v_gave_contact then
        v_code := 'invalid_contact';
        v_error := 'The phone or email is not valid. A phone needs its country code, for example +919812345678.';
      elsif v_visitor is null then
        v_code := 'no_contact';
        v_error := 'No phone, email or visitor_id was given.';
      end if;
    end if;

    if v_code is null then
      -- A known partner decides the source. An unknown partner id is ignored.
      select x.id, x.type into v_partner, v_partner_type
      from public.partners x where x.id = lower(btrim(p ->> 'partner_id'));
      if v_partner is not null then
        v_source := v_partner_type;
      elsif v_source not in ('search', 'paid', 'counsellor', 'platform', 'referral', 'ambassador', 'direct') then
        v_source := case when v_referrer is not null then 'referral' else 'unknown' end;
      end if;

      -- One request at a time per phone, email and visitor. Sorted, so two requests cannot deadlock.
      for v_key in
        select k from unnest(array['phone:' || v_phone, 'email:' || v_email, 'visitor:' || v_visitor]) as k
        where k is not null order by k
      loop
        perform pg_advisory_xact_lock(hashtextextended(v_key, 0));
      end loop;

      -- The old site and old workflow still add leads without identities, so leads.phone is checked too.
      if v_phone is not null then
        select i.lead_phone into v_lead from public.lead_identities i where i.kind = 'phone' and i.value = v_phone;
        if v_lead is null then
          select l.phone into v_lead from public.leads l where l.phone = v_phone;
        end if;
      end if;
      if v_email is not null then
        select i.lead_phone into v_email_lead from public.lead_identities i where i.kind = 'email' and i.value = v_email;
      end if;

      if v_lead is not null then
        v_matched := 'phone';
        if v_email_lead is not null and v_email_lead <> v_lead then
          v_reason := format('Phone %s matches this lead, but email %s belongs to lead %s.', v_phone, v_email, v_email_lead);
        end if;
      elsif v_email_lead is not null then
        v_lead := v_email_lead;
        v_matched := 'email';
      elsif v_phone is null and v_email is null then
        v_matched := 'anonymous';
      elsif v_medium = 'crm' then
        v_code := 'lead_not_found';
        v_error := 'A CRM change needs a lead that already exists.';
      elsif v_phone is null then
        v_code := 'phone_required';
        v_error := 'No lead has this email, and a new lead needs the student''s own phone number.';
      else
        insert into public.leads (phone, name, owner, crm_stage)
        values (v_phone, nullif(btrim(p ->> 'name'), ''), nullif(btrim(p ->> 'owner'), ''), 'new')
        on conflict (phone) do nothing;
        -- Not found means the old site added this phone a moment ago.
        v_is_new := found;
        v_matched := case when v_is_new then 'new' else 'phone' end;
        v_lead := v_phone;
      end if;
    end if;

    if v_code is null then
      if v_lead is not null then
        -- Nobody refers themselves.
        if v_referrer in (v_lead, v_phone) then
          v_referrer := null;
          if v_source = 'referral' then v_source := 'unknown'; end if;
        end if;

        -- An email that belongs to another lead stays with that lead.
        insert into public.lead_identities (kind, value, lead_phone)
        select n.kind, n.value, v_lead
        from (values ('phone', v_phone), ('email', v_email)) as n (kind, value)
        where n.value is not null
        on conflict (kind, value) do nothing;

        if v_medium = 'crm' then
          -- A staff action, not a touch from the student: the sources stay as they are.
          if v_type = 'stage_change' and v_fields ->> 'stage' in ('new', 'applied', 'offer', 'deposit_paid', 'visa_granted') then
            update public.leads l set crm_stage = v_fields ->> 'stage' where l.phone = v_lead;
          end if;
        else
          -- The first known source is written together with its partner, referrer and utm, then never changed.
          -- On the right-hand side l.lead_source is still the old value.
          update public.leads l set
            name = coalesce(nullif(l.name, ''), nullif(btrim(p ->> 'name'), '')),
            email = case when v_reason is null then coalesce(l.email, v_email) else l.email end,
            lead_source = case when l.lead_source = 'unknown' then v_source else l.lead_source end,
            partner_id = case when l.lead_source = 'unknown' and v_source <> 'unknown' then v_partner else l.partner_id end,
            referrer_phone = case when l.lead_source = 'unknown' and v_source <> 'unknown' then v_referrer else l.referrer_phone end,
            utm = case when l.lead_source = 'unknown' and v_source <> 'unknown' then v_utm else l.utm end,
            latest_source = case when v_source = 'unknown' then coalesce(l.latest_source, v_source) else v_source end,
            needs_review = l.needs_review or v_reason is not null,
            review_reason = case
              when v_reason is null or position(v_reason in coalesce(l.review_reason, '')) > 0 then l.review_reason
              else concat_ws(' ', l.review_reason, v_reason)
            end
          where l.phone = v_lead;
        end if;
        select l.needs_review into v_needs_review from public.leads l where l.phone = v_lead;

        -- This browser's earlier anonymous events now belong to the lead.
        if v_visitor is not null then
          update public.events e set lead_phone = v_lead where e.visitor_id = v_visitor and e.lead_phone is null;
          get diagnostics v_merged = row_count;
        end if;
      end if;

      if v_type is not null then
        insert into public.events (lead_phone, visitor_id, source, type, text, fields, request_id, lead_source, partner_id)
        values (v_lead, v_visitor, v_medium, v_type, v_text, v_fields, v_request,
                case when v_medium <> 'crm' then v_source end,
                case when v_medium <> 'crm' then v_partner end)
        returning id into v_event_id;
      end if;

      v_result := jsonb_build_object(
        'ok', true, 'request_id', v_request, 'lead_phone', v_lead, 'event_id', v_event_id,
        'is_new', v_is_new, 'matched_by', v_matched, 'needs_review', v_needs_review,
        'merged_events', v_merged, 'duplicate', false);
      update public.intake_raw r set status = 'processed', error = null, result = v_result where r.request_id = v_request;
      return v_result;
    end if;
  exception when others then
    v_code := 'database_error';
    v_error := sqlerrm;
  end;

  -- A failed request can be sent again with the same request_id.
  v_result := jsonb_build_object('ok', false, 'request_id', v_request, 'code', v_code, 'error', v_error);
  update public.intake_raw r set status = 'failed', error = v_code || ': ' || v_error, result = v_result
  where r.request_id = v_request;
  return v_result;
end
$$;


-- 6. Existing leads: register their phones ----------------------------------------------------------

insert into public.lead_identities (kind, value, lead_phone)
select 'phone', public.intake_phone(l.phone), l.phone
from public.leads l
where public.intake_phone(l.phone) is not null
  and not exists (select 1 from public.partners x where public.intake_phone(x.phone) = public.intake_phone(l.phone))
order by l.created_at
on conflict (kind, value) do nothing;


-- 7. Open demo access, matching leads and events. FAKE DATA ONLY. -----------------------------------

alter table public.partners enable row level security;
alter table public.lead_identities enable row level security;
alter table public.intake_raw enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['partners', 'lead_identities', 'intake_raw'] loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'demo open access') then
      execute format('create policy "demo open access" on public.%I for all to anon using (true) with check (true)', t);
    end if;
  end loop;
end
$$;

grant select, insert, update, delete on public.partners, public.lead_identities, public.intake_raw to anon;
grant execute on function public.intake_phone(text), public.intake_email(text), public.intake_touch(jsonb) to anon;

-- Make the REST API see the new tables and function straight away.
notify pgrst, 'reload schema';

commit;


-- 8. Quick look (read only) -------------------------------------------------------------------------
-- leads and phone_identities should be equal, and partners should be 3.
select
  (select count(*) from public.leads) as leads,
  (select count(*) from public.lead_identities where kind = 'phone') as phone_identities,
  (select count(*) from public.partners) as partners,
  (select count(*) from public.events) as events,
  (select count(*) from public.events where lead_phone is null) as anonymous_events;
