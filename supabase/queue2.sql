-- Intent Radar: tabs, timers and Undo for My queue.
-- Run supabase/queue.sql first. Then paste this into the Supabase SQL Editor and run it.
-- Running it again is safe and changes nothing.
--
-- Additive only: it adds two columns on call_results, one column on leads and one new function,
-- queue_step. The old function, queue_result, stays as it is, so pages that are still open keep working.
-- Nothing is dropped, renamed or deleted.
--
-- Row-level security stays OPEN, like the other demo tables. FAKE DATA ONLY.

begin;

-- If a live request holds a table, give up after 5 seconds instead of blocking the site. Then run it again.
set local lock_timeout = '5s';


-- 1. New columns ------------------------------------------------------------------------------------

-- A plain result (connected, no_answer, ...) has no step. A correction has one, and its result column
-- says which result it is about.
alter table public.call_results
  add column if not exists step text
    constraint call_results_step_check
    check (step in ('change_time', 'call_now', 'move_back', 'undo')),
  add column if not exists target_id bigint;   -- the call_results row that undo or move_back cancels

-- The lead's queue state before its last step, for Undo. result_id is the step it belongs to.
alter table public.leads
  add column if not exists queue_prev jsonb;


-- 2. The one function that saves a step and updates its lead ----------------------------------------
--
-- POST /rest/v1/rpc/queue_step  with body  {"payload": { ... }}
--
-- Payload keys:
--   request_id       one per button press; the same id again returns the first answer and saves nothing
--   phone            the lead's main phone (leads.phone)
--   agent            who pressed the button
--   action           connected, no_answer, call_later, booked, lost, take_over,
--                    change_time, call_now, move_back or undo
--   note             optional
--   reason           for lost: price, booked_elsewhere, visa, no_reply or other
--   due_at           for call_later and change_time; optional follow-up for connected. In the future.
--   in_minutes       for no_answer: how long until the lead comes back
--   target_id        for move_back: the call_results row it corrects, or null
--   seen_event_id    id of the student's newest message on the agent's screen, or null
--   seen_result_id   leads.queue_result_id on the agent's screen, or null. For undo: the step to undo.
--
-- Returns {ok: true, result_id, status, due_at, no_answers, duplicate} or {ok: false, code, error}.
-- The HTTP status is 200 either way, so callers must check ok.
create or replace function public.queue_step(payload jsonb) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  p jsonb := coalesce($1, '{}'::jsonb);
  v_request text := coalesce(nullif(btrim(p ->> 'request_id'), ''), gen_random_uuid()::text);
  v_agent text := nullif(btrim(p ->> 'agent'), '');
  v_action text := p ->> 'action';
  v_reason text := case when p ->> 'action' = 'lost' then p ->> 'reason' end;
  v_note text := nullif(btrim(p ->> 'note'), '');
  v_lead public.leads%rowtype;
  v_saved public.call_results%rowtype;
  v_prev jsonb;
  v_result text;          -- what goes in call_results.result
  v_step text;            -- and in call_results.step
  v_target bigint;
  v_owner text;           -- the lead after this step
  v_status text;
  v_due timestamptz;
  v_no_answers integer;
  v_seen_event bigint;
begin
  -- Two agents pressing a button on the same lead queue here, one after the other.
  select l.* into v_lead from public.leads l where l.phone = p ->> 'phone' for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'lead_not_found', 'error', 'This lead does not exist.');
  end if;

  select r.* into v_saved from public.call_results r where r.request_id = v_request;
  if found then
    return jsonb_build_object('ok', true, 'result_id', v_saved.id, 'status', v_lead.queue_status,
      'due_at', v_lead.queue_due_at, 'no_answers', v_lead.queue_no_answers, 'duplicate', true);
  end if;

  if v_agent is null then
    return jsonb_build_object('ok', false, 'code', 'agent_required', 'error', 'Pick an agent first.');
  end if;
  -- Someone else saved a step since this agent's screen was updated.
  if v_lead.queue_result_id is distinct from (p ->> 'seen_result_id')::bigint then
    return jsonb_build_object('ok', false, 'code', 'changed', 'error', 'Someone just updated this lead. Check it and try again.');
  end if;

  -- Start from the lead as it is; each action changes only what it needs.
  v_result := v_action;
  v_owner := v_lead.owner;
  v_status := v_lead.queue_status;
  v_due := v_lead.queue_due_at;
  v_no_answers := v_lead.queue_no_answers;
  v_seen_event := v_lead.queue_seen_event_id;
  v_prev := jsonb_build_object('owner', v_owner, 'status', v_status, 'due_at', v_due,
    'no_answers', v_no_answers, 'seen_event_id', v_seen_event);

  if v_action in ('connected', 'no_answer', 'call_later', 'booked', 'lost') then
    if v_action = 'lost' and (v_reason is null or v_reason not in ('price', 'booked_elsewhere', 'visa', 'no_reply', 'other')) then
      return jsonb_build_object('ok', false, 'code', 'reason_required', 'error', 'Pick a reason.');
    end if;
    v_seen_event := (p ->> 'seen_event_id')::bigint;
    -- In a row means no other result and no new message in between.
    v_no_answers := case
      when v_action <> 'no_answer' then 0
      when v_status = 'no_answer' and v_lead.queue_seen_event_id is not distinct from v_seen_event then v_no_answers + 1
      else 1 end;
    v_due := case v_action
      when 'no_answer' then now() + make_interval(mins => (p ->> 'in_minutes')::integer)
      when 'call_later' then (p ->> 'due_at')::timestamptz
      when 'connected' then (p ->> 'due_at')::timestamptz end;
    v_status := v_action;
    if (v_due is null and v_action in ('no_answer', 'call_later')) or v_due <= now() then
      return jsonb_build_object('ok', false, 'code', 'invalid_time', 'error', 'Pick a time in the future.');
    end if;

  elsif v_action = 'take_over' then
    v_owner := v_agent;

  elsif v_action in ('change_time', 'call_now', 'move_back') then
    if v_status is null or (v_action <> 'move_back' and v_status not in ('no_answer', 'call_later')) then
      return jsonb_build_object('ok', false, 'code', 'wrong_tab', 'error', 'This lead has already moved.');
    end if;
    v_result := v_status;
    v_step := v_action;
    if v_action = 'change_time' then
      v_due := (p ->> 'due_at')::timestamptz;
      if v_due is null or v_due <= now() then
        return jsonb_build_object('ok', false, 'code', 'invalid_time', 'error', 'Pick a time in the future.');
      end if;
    elsif v_action = 'call_now' then
      v_due := now();
    else
      select r.id into v_target from public.call_results r
      where r.id = (p ->> 'target_id')::bigint and r.lead_phone = v_lead.phone;
      v_status := null;
      v_due := null;
      v_no_answers := 0;
    end if;

  elsif v_action = 'undo' then
    v_prev := v_lead.queue_prev;
    if v_prev is null or (v_prev ->> 'result_id')::bigint is distinct from v_lead.queue_result_id then
      return jsonb_build_object('ok', false, 'code', 'nothing_to_undo', 'error', 'There is nothing to undo.');
    end if;
    v_step := 'undo';
    v_target := v_lead.queue_result_id;
    select r.result into v_result from public.call_results r where r.id = v_target;
    v_owner := v_prev ->> 'owner';
    v_status := v_prev ->> 'status';
    v_due := (v_prev ->> 'due_at')::timestamptz;
    v_no_answers := (v_prev ->> 'no_answers')::integer;
    v_seen_event := (v_prev ->> 'seen_event_id')::bigint;

  else
    return jsonb_build_object('ok', false, 'code', 'invalid_action', 'error', 'This action is not known.');
  end if;

  insert into public.call_results (request_id, lead_phone, agent, result, step, target_id, note, reason, due_at, previous_owner, seen_event_id)
  values (v_request, v_lead.phone, v_agent, v_result, v_step, v_target, v_note, v_reason,
          case when v_action in ('connected', 'no_answer', 'call_later', 'change_time') then v_due end,
          case when v_action = 'take_over' then v_lead.owner end, (p ->> 'seen_event_id')::bigint)
  returning * into v_saved;

  update public.leads l set
    owner = v_owner,
    queue_status = v_status,
    queue_due_at = v_due,
    queue_no_answers = v_no_answers,
    queue_seen_event_id = v_seen_event,
    queue_result_id = v_saved.id,
    -- An undo cannot be undone.
    queue_prev = case when v_action <> 'undo' then v_prev || jsonb_build_object('result_id', v_saved.id) end
  where l.phone = v_lead.phone;

  return jsonb_build_object('ok', true, 'result_id', v_saved.id, 'status', v_status,
    'due_at', v_due, 'no_answers', v_no_answers, 'duplicate', false);
exception when others then
  -- The step and the lead update are undone together.
  return jsonb_build_object('ok', false, 'code', 'database_error', 'error', sqlerrm);
end
$$;


-- 3. Open demo access -------------------------------------------------------------------------------

-- call_results already has its open demo policy from queue.sql, and it covers the new columns.
grant execute on function public.queue_step(jsonb) to anon;

-- Make the REST API see the new columns and function straight away.
notify pgrst, 'reload schema';

commit;


-- 4. Quick look (read only) -------------------------------------------------------------------------
-- How many leads have each result now. "to call" also counts leads that never had one.
select coalesce(queue_status, 'to call') as queue_status, count(*) as leads
from public.leads group by 1 order by 1;
