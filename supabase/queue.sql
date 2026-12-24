-- Intent Radar: the agent queue ("My queue").
-- Run supabase/part1.sql first. Then paste this into the Supabase SQL Editor and run it.
-- Running it again is safe and changes nothing.
--
-- Additive only: it adds one table, five columns on leads and one function. It never drops, renames
-- or deletes anything, so the live site and the n8n workflow keep working.
--
-- Row-level security is OPEN here, like the other demo tables: anyone with the page can read and
-- write call results. FAKE DATA ONLY.

begin;

-- If a live request holds a table, give up after 5 seconds instead of blocking the site. Then run it again.
set local lock_timeout = '5s';


-- 1. Every result button press, kept as history -----------------------------------------------------

create table if not exists public.call_results (
  id bigint generated always as identity primary key,
  request_id text not null unique,
  lead_phone text not null references public.leads (phone) on delete cascade,
  agent text not null,
  result text not null check (result in ('connected', 'no_answer', 'call_later', 'booked', 'lost', 'take_over')),
  note text,
  reason text check (reason in ('price', 'booked_elsewhere', 'visa', 'no_reply', 'other')),
  due_at timestamptz,            -- when the lead comes back, for no_answer and call_later
  previous_owner text,           -- for take_over
  seen_event_id bigint,          -- the student's newest message when the button was pressed
  created_at timestamptz not null default now()
);
create index if not exists call_results_lead_phone_idx on public.call_results (lead_phone);


-- 2. Where each lead stands in the queue ------------------------------------------------------------

-- queue_status is null until the first result. A student message with an id above queue_seen_event_id
-- is newer than the last result, so it brings the lead back (except after booked).
alter table public.leads
  add column if not exists queue_status text
    constraint leads_queue_status_check
    check (queue_status in ('connected', 'no_answer', 'call_later', 'booked', 'lost')),
  add column if not exists queue_due_at timestamptz,
  add column if not exists queue_no_answers integer not null default 0,
  add column if not exists queue_seen_event_id bigint,
  add column if not exists queue_result_id bigint;


-- 3. The one function that saves a result and updates its lead --------------------------------------
--
-- POST /rest/v1/rpc/queue_result  with body  {"payload": { ... }}
--
-- Payload keys:
--   request_id       one per button press; the same id again returns the first answer and saves nothing
--   phone            the lead's main phone (leads.phone)
--   agent            who pressed the button
--   result           connected, no_answer, call_later, booked, lost or take_over
--   note             optional
--   reason           for lost: price, booked_elsewhere, visa, no_reply or other
--   due_at           for call_later: a time in the future
--   retry_minutes    for no_answer: how long until the lead comes back
--   seen_event_id    id of the student's newest message on the agent's screen, or null
--   seen_result_id   leads.queue_result_id on the agent's screen, or null
--
-- Returns {ok: true, result_id, due_at, no_answers, duplicate} or {ok: false, code, error}.
-- The HTTP status is 200 either way, so callers must check ok.
create or replace function public.queue_result(payload jsonb) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  p jsonb := coalesce($1, '{}'::jsonb);
  v_request text := coalesce(nullif(btrim(p ->> 'request_id'), ''), gen_random_uuid()::text);
  v_agent text := nullif(btrim(p ->> 'agent'), '');
  v_result text := p ->> 'result';
  v_reason text := case when p ->> 'result' = 'lost' then p ->> 'reason' end;
  v_note text := nullif(btrim(p ->> 'note'), '');
  v_lead public.leads%rowtype;
  v_saved public.call_results%rowtype;
  v_due timestamptz;
  v_seen_event bigint;
  v_no_answers integer := 0;
begin
  -- Two agents pressing a button on the same lead queue here, one after the other.
  select l.* into v_lead from public.leads l where l.phone = p ->> 'phone' for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'lead_not_found', 'error', 'This lead does not exist.');
  end if;

  select r.* into v_saved from public.call_results r where r.request_id = v_request;
  if found then
    return jsonb_build_object('ok', true, 'result_id', v_saved.id, 'due_at', v_saved.due_at,
      'no_answers', v_lead.queue_no_answers, 'duplicate', true);
  end if;

  if v_agent is null then
    return jsonb_build_object('ok', false, 'code', 'agent_required', 'error', 'Pick an agent first.');
  end if;
  if v_result is null or v_result not in ('connected', 'no_answer', 'call_later', 'booked', 'lost', 'take_over') then
    return jsonb_build_object('ok', false, 'code', 'invalid_result', 'error', 'This result is not known.');
  end if;
  if v_result = 'lost' and (v_reason is null or v_reason not in ('price', 'booked_elsewhere', 'visa', 'no_reply', 'other')) then
    return jsonb_build_object('ok', false, 'code', 'reason_required', 'error', 'Pick a reason.');
  end if;

  v_seen_event := (p ->> 'seen_event_id')::bigint;

  -- Someone else saved a result since this agent's screen was updated.
  if v_lead.queue_result_id is distinct from (p ->> 'seen_result_id')::bigint then
    return jsonb_build_object('ok', false, 'code', 'changed', 'error', 'Someone just updated this lead. Check it and try again.');
  end if;

  if v_result = 'no_answer' then
    v_due := now() + make_interval(mins => (p ->> 'retry_minutes')::integer);
    -- In a row means no other result and no new message in between.
    v_no_answers := 1 + case
      when v_lead.queue_status = 'no_answer' and v_lead.queue_seen_event_id is not distinct from v_seen_event
      then v_lead.queue_no_answers else 0 end;
  elsif v_result = 'call_later' then
    v_due := (p ->> 'due_at')::timestamptz;
  end if;
  if v_result in ('no_answer', 'call_later') and (v_due is null or v_due <= now()) then
    return jsonb_build_object('ok', false, 'code', 'invalid_time', 'error', 'Pick a time in the future.');
  end if;

  insert into public.call_results (request_id, lead_phone, agent, result, note, reason, due_at, previous_owner, seen_event_id)
  values (v_request, v_lead.phone, v_agent, v_result, v_note, v_reason, v_due,
          case when v_result = 'take_over' then v_lead.owner end, v_seen_event)
  returning * into v_saved;

  if v_result = 'take_over' then
    -- Only the owner changes. The timer keeps running.
    update public.leads l set owner = v_agent, queue_result_id = v_saved.id where l.phone = v_lead.phone;
    v_no_answers := v_lead.queue_no_answers;
  else
    update public.leads l set
      queue_status = v_result,
      queue_due_at = v_due,
      queue_no_answers = v_no_answers,
      queue_seen_event_id = v_seen_event,
      queue_result_id = v_saved.id
    where l.phone = v_lead.phone;
  end if;

  return jsonb_build_object('ok', true, 'result_id', v_saved.id, 'due_at', v_due,
    'no_answers', v_no_answers, 'duplicate', false);
exception when others then
  -- The result and the lead update are undone together.
  return jsonb_build_object('ok', false, 'code', 'database_error', 'error', sqlerrm);
end
$$;


-- 4. Open demo access, matching the other tables. FAKE DATA ONLY. -----------------------------------

alter table public.call_results enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'call_results' and policyname = 'demo open access') then
    create policy "demo open access" on public.call_results for all to anon using (true) with check (true);
  end if;
end
$$;

grant select, insert, update, delete on public.call_results to anon;
grant execute on function public.queue_result(jsonb) to anon;

-- Make the REST API see the new table and function straight away.
notify pgrst, 'reload schema';

commit;


-- 5. Quick look (read only) -------------------------------------------------------------------------
-- Both numbers are 0 after the first run.
select
  (select count(*) from public.call_results) as call_results,
  (select count(*) from public.leads where queue_status is not null) as leads_with_a_result;
