-- Intent Radar: put the demo data back before each demo.
-- Paste this into the Supabase SQL Editor and run it. Run it again whenever you want a clean start.
--
-- THIS DELETES every lead, event, saved intake and call result, then puts back the 15 original demo leads.
-- Partners are kept. Needs part1.sql, queue.sql and queue2.sql to have been run once.
--
-- The leads and their 69 events are the original seed. Every date is counted back from the moment you
-- run this, with the original gaps. The sources and the call results are added for the demo.
-- "Jan 2027" and "Sep 2027" are intakes and stay as they are.

begin;

-- If a live request holds a table, give up after 5 seconds instead of blocking the site. Then run it again.
set local lock_timeout = '5s';
-- Nobody can save while this runs. Reading still works.
lock table public.leads, public.events, public.lead_identities, public.intake_raw, public.call_results
  in share row exclusive mode;


-- 1. Clear ------------------------------------------------------------------------------------------

delete from public.call_results where true;
delete from public.intake_raw where true;
delete from public.lead_identities where true;
delete from public.events where true;
delete from public.leads where true;


-- 2. The 15 original leads, now with a source -------------------------------------------------------
-- created_at is the moment of the reset. The live-data test reads it from there.

insert into public.leads
  (phone, name, city, course, university, intake, crm_stage, owner, lead_source, partner_id, latest_source, created_at)
select v.*, v.lead_source, now()
from (values
  ('+919800000001', 'Aarav Nair', 'Pune', 'MSc Data Science', 'City, University of London', 'Jan 2027', 'visa_granted', 'Riya', 'direct', null),
  ('+919800000002', 'Priya Deshmukh', 'Nagpur', 'MSc Management', 'King''s College London', 'Jan 2027', 'deposit_paid', 'Kabir', 'counsellor', 'lantern-advisors'),
  ('+919800000003', 'Vikram Singh', 'Jaipur', 'MSc Computer Science', 'Brunel University London', 'Jan 2027', 'offer', 'Kabir', 'platform', 'campuskite'),
  ('+919800000004', 'Karan Malhotra', 'Chandigarh', 'MSc Finance', 'University of Westminster', 'Jan 2027', 'offer', 'Riya', 'referral', null),
  ('+919800000005', 'Meera Joshi', 'Mumbai', 'MA Design', 'University of the Arts London', 'Sep 2027', 'offer', 'Kabir', 'paid', null),
  ('+919800000006', 'Sneha Kulkarni', 'Pune', 'MSc Data Science', 'UCL', 'Sep 2027', 'applied', 'Riya', 'direct', null),
  ('+919800000007', 'Ananya Rao', 'Hyderabad', 'MSc Public Health', 'UCL', 'Sep 2027', 'applied', 'Kabir', 'direct', null),
  ('+919800000008', 'Dev Patel', 'Ahmedabad', 'MSc Marketing', null, 'Sep 2027', 'new', 'Kabir', 'direct', null),
  ('+919800000009', 'Ishita Banerjee', 'Kolkata', 'LLM', 'King''s College London', 'Sep 2027', 'applied', 'Riya', 'counsellor', 'lantern-advisors'),
  ('+919800000010', 'Neha Reddy', 'Bengaluru', 'MSc Biotechnology', 'Queen Mary University of London', 'Sep 2027', 'new', 'Kabir', 'search', null),
  ('+919800000011', 'Arjun Kapoor', 'Delhi', 'MSc Engineering', 'Imperial College London', 'Jan 2027', 'offer', 'Riya', 'search', null),
  ('+919800000012', 'Tanvi Shah', 'Surat', 'MSc Finance', 'LSE', 'Sep 2027', 'offer', 'Kabir', 'platform', 'campuskite'),
  ('+919800000013', 'Rahul Mehta', 'Indore', 'MBA', 'Imperial College London', 'Sep 2027', 'new', 'Riya', 'referral', null),
  ('+919800000014', 'Simran Gill', 'Ludhiana', 'MSc Nursing', 'University of Greenwich', 'Jan 2027', 'applied', 'Kabir', 'counsellor', 'lantern-advisors'),
  ('+919800000015', 'Zoya Khan', 'Bhopal', 'MSc Architecture', 'UCL', 'Jan 2027', 'visa_granted', 'Riya', 'counsellor', 'lantern-advisors')
) as v (phone, name, city, course, university, intake, crm_stage, owner, lead_source, partner_id);

-- So a new message from the same number finds its lead.
insert into public.lead_identities (kind, value, lead_phone)
select 'phone', l.phone, l.phone from public.leads l;


-- 3. Their 69 original events -----------------------------------------------------------------------

insert into public.events (lead_phone, source, type, text, fields, created_at)
select v.phone, v.source, v.type, v.text, v.fields::jsonb, now() - make_interval(hours => v.hours_ago)
from (values
  (1, '+919800000001', 52, 'crm', 'stage_change', 'Stage moved to visa_granted',
    '{"stage": "visa_granted"}'),
  (2, '+919800000001', 49, 'web', 'room_saved', 'Saved: studio in Islington, 1,150 GBP per month', '{}'),
  (3, '+919800000001', 30, 'web', 'room_saved', 'Saved: en-suite in Clerkenwell, 1,050 GBP per month', '{}'),
  (4, '+919800000001', 29, 'web', 'price_view', 'Viewed price breakdown and deposit terms', '{}'),
  (5, '+919800000001', 28, 'web', 'enquiry_started', 'Started a booking enquiry, did not finish', '{}'),
  (6, '+919800000001', 26, 'whatsapp', 'message', 'Got my visa today! Need a room near City before ' || to_char(now() + interval '33 days', 'FMDD Mon') || '. Budget around 1100 a month',
    '{"city": "London", "intake": "Jan 2027", "parent": false, "status": "active", "objection": null, "budget_gbp": 1100, "university": "City, University of London", "visa_status": "granted", "move_in_days": 33, "asked_housing": true}'),
  (7, '+919800000002', 144, 'crm', 'stage_change', 'Stage moved to deposit_paid',
    '{"stage": "deposit_paid"}'),
  (8, '+919800000002', 99, 'web', 'listing_view', 'Viewed halls near the Strand', '{}'),
  (9, '+919800000002', 98, 'web', 'listing_view', 'Viewed halls near Waterloo', '{}'),
  (10, '+919800000002', 73, 'call', 'call_note', 'Father spoke on the call. Deposit paid, CAS expected this week. Wants halls near the Strand in a safe area, will pay rent by bank transfer.',
    '{"city": "London", "intake": "Jan 2027", "parent": true, "status": "active", "objection": null, "budget_gbp": 1400, "university": "King''s College London", "visa_status": "awaiting CAS", "move_in_days": 40, "asked_housing": true}'),
  (11, '+919800000003', 288, 'crm', 'stage_change', 'Stage moved to offer',
    '{"stage": "offer"}'),
  (12, '+919800000003', 99, 'call', 'call_note', 'Choosing between Brunel and one other London university. Will decide and pay the deposit by ' || to_char(now() + interval '9 days', 'FMDD Mon') || '. Budget about 950.',
    '{"city": "London", "intake": "Jan 2027", "parent": false, "status": "active", "objection": null, "budget_gbp": 950, "university": "Brunel University London", "visa_status": "not applied yet", "move_in_days": 38, "asked_housing": false}'),
  (13, '+919800000003', 54, 'web', 'listing_view', 'Viewed Uxbridge listings', '{}'),
  (14, '+919800000003', 53, 'web', 'listing_view', 'Viewed Hayes listings', '{}'),
  (15, '+919800000003', 52, 'web', 'room_saved', 'Saved: studio near Brunel campus', '{}'),
  (16, '+919800000003', 49, 'whatsapp', 'message', 'Can you send options near Uxbridge?',
    '{"city": "London", "intake": "Jan 2027", "parent": false, "status": "active", "objection": null, "budget_gbp": null, "university": "Brunel University London", "visa_status": null, "move_in_days": null, "asked_housing": true}'),
  (17, '+919800000015', 29, 'crm', 'stage_change', 'Stage moved to visa_granted',
    '{"stage": "visa_granted"}'),
  (18, '+919800000015', 27, 'whatsapp', 'message', 'Visa came! Is anything available near Bloomsbury?',
    '{"city": "London", "intake": "Jan 2027", "parent": false, "status": "active", "objection": null, "budget_gbp": null, "university": "UCL", "visa_status": "granted", "move_in_days": 30, "asked_housing": true}'),
  (19, '+919800000004', 360, 'crm', 'stage_change', 'Stage moved to offer',
    '{"stage": "offer"}'),
  (20, '+919800000004', 482, 'web', 'listing_view', 'Viewed Marylebone listings', '{}'),
  (21, '+919800000004', 481, 'web', 'listing_view', 'Viewed Harrow listings', '{}'),
  (22, '+919800000004', 476, 'web', 'listing_view', 'Viewed Wembley listings', '{}'),
  (23, '+919800000004', 436, 'web', 'price_view', 'Viewed price breakdown', '{}'),
  (24, '+919800000004', 218, 'whatsapp', 'message', 'Jan se room chahiye, budget around 800. Sab kuch bahut expensive lag raha hai.',
    '{"city": "London", "intake": "Jan 2027", "parent": false, "status": "active", "objection": "price too high", "budget_gbp": 800, "university": "University of Westminster", "visa_status": null, "move_in_days": 45, "asked_housing": true}'),
  (25, '+919800000005', 480, 'crm', 'stage_change', 'Stage moved to offer',
    '{"stage": "offer"}'),
  (26, '+919800000005', 123, 'web', 'listing_view', 'Viewed Camberwell listings', '{}'),
  (27, '+919800000005', 122, 'web', 'listing_view', 'Viewed Peckham listings', '{}'),
  (28, '+919800000005', 121, 'web', 'room_saved', 'Saved: studio in Camberwell', '{}'),
  (29, '+919800000005', 144, 'whatsapp', 'message', 'Hi, I got my UAL offer. How early can I reserve a room for September? Budget 1000.',
    '{"city": "London", "intake": "Sep 2027", "parent": false, "status": "active", "objection": null, "budget_gbp": 1000, "university": "University of the Arts London", "visa_status": null, "move_in_days": 270, "asked_housing": true}'),
  (30, '+919800000006', 600, 'crm', 'stage_change', 'Stage moved to applied',
    '{"stage": "applied"}'),
  (31, '+919800000006', 197, 'web', 'listing_view', 'Viewed Bloomsbury listings', '{}'),
  (32, '+919800000006', 196, 'web', 'listing_view', 'Viewed Camden listings', '{}'),
  (33, '+919800000006', 195, 'web', 'listing_view', 'Viewed King''s Cross listings', '{}'),
  (34, '+919800000006', 194, 'web', 'listing_view', 'Viewed Euston listings', '{}'),
  (35, '+919800000006', 193, 'web', 'listing_view', 'Viewed Holborn listings', '{}'),
  (36, '+919800000006', 242, 'web', 'enquiry_started', 'Started an enquiry, did not finish', '{}'),
  (37, '+919800000006', 291, 'web', 'price_view', 'Viewed price breakdown', '{}'),
  (38, '+919800000006', 216, 'whatsapp', 'message', 'Is accommodation guaranteed at UCL halls? What is the usual price range?',
    '{"city": "London", "intake": "Sep 2027", "parent": false, "status": "active", "objection": null, "budget_gbp": null, "university": "UCL", "visa_status": null, "move_in_days": null, "asked_housing": true}'),
  (39, '+919800000007', 432, 'crm', 'stage_change', 'Stage moved to applied',
    '{"stage": "applied"}'),
  (40, '+919800000007', 147, 'web', 'listing_view', 'Viewed Bloomsbury listings', '{}'),
  (41, '+919800000007', 146, 'web', 'listing_view', 'Viewed Camden listings', '{}'),
  (42, '+919800000007', 120, 'whatsapp', 'message', 'Namaste, I am Ananya''s mother. Is the area near UCL safe for girls? We are thinking of about 1000 pounds a month.',
    '{"city": "London", "intake": "Sep 2027", "parent": true, "status": "active", "objection": null, "budget_gbp": 1000, "university": "UCL", "visa_status": null, "move_in_days": null, "asked_housing": true}'),
  (43, '+919800000008', 77, 'web', 'listing_view', 'Viewed Stratford listings', '{}'),
  (44, '+919800000008', 76, 'web', 'listing_view', 'Viewed Canary Wharf listings', '{}'),
  (45, '+919800000008', 75, 'web', 'listing_view', 'Viewed Shoreditch listings', '{}'),
  (46, '+919800000008', 74, 'web', 'room_saved', 'Saved: studio in Stratford', '{}'),
  (47, '+919800000008', 73, 'web', 'price_view', 'Viewed price breakdown', '{}'),
  (48, '+919800000009', 672, 'crm', 'stage_change', 'Stage moved to applied',
    '{"stage": "applied"}'),
  (49, '+919800000009', 219, 'web', 'listing_view', 'Viewed Strand listings', '{}'),
  (50, '+919800000009', 218, 'web', 'listing_view', 'Viewed Waterloo listings', '{}'),
  (51, '+919800000009', 264, 'whatsapp', 'message', 'Hi, just exploring. When should I start looking for housing? Applied to KCL last week.',
    '{"city": "London", "intake": "Sep 2027", "parent": false, "status": "active", "objection": null, "budget_gbp": null, "university": "King''s College London", "visa_status": null, "move_in_days": null, "asked_housing": true}'),
  (52, '+919800000010', 315, 'web', 'listing_view', 'Viewed Mile End listings', '{}'),
  (53, '+919800000010', 314, 'web', 'listing_view', 'Viewed Whitechapel listings', '{}'),
  (54, '+919800000010', 313, 'web', 'price_view', 'Viewed price breakdown', '{}'),
  (55, '+919800000010', 288, 'whatsapp', 'message', 'Can someone send me a guide on student housing in London?',
    '{"city": "London", "intake": "Sep 2027", "parent": false, "status": "active", "objection": null, "budget_gbp": null, "university": "Queen Mary University of London", "visa_status": null, "move_in_days": null, "asked_housing": true}'),
  (56, '+919800000011', 1200, 'crm', 'stage_change', 'Stage moved to offer',
    '{"stage": "offer"}'),
  (57, '+919800000011', 1083, 'web', 'listing_view', 'Viewed South Kensington listings', '{}'),
  (58, '+919800000011', 1082, 'web', 'listing_view', 'Viewed Earl''s Court listings', '{}'),
  (59, '+919800000011', 1081, 'web', 'listing_view', 'Viewed Hammersmith listings', '{}'),
  (60, '+919800000011', 960, 'whatsapp', 'message', 'Looking for rooms near Imperial under 1000',
    '{"city": "London", "intake": "Jan 2027", "parent": false, "status": "active", "objection": null, "budget_gbp": 1000, "university": "Imperial College London", "visa_status": null, "move_in_days": 60, "asked_housing": true}'),
  (61, '+919800000012', 240, 'crm', 'stage_change', 'Stage moved to offer',
    '{"stage": "offer"}'),
  (62, '+919800000012', 482, 'web', 'listing_view', 'Viewed Holborn listings', '{}'),
  (63, '+919800000012', 481, 'web', 'listing_view', 'Viewed Aldwych listings', '{}'),
  (64, '+919800000012', 168, 'whatsapp', 'message', 'Thanks, I already booked a room through my university halls.',
    '{"city": "London", "intake": "Sep 2027", "parent": false, "status": "booked_elsewhere", "objection": null, "budget_gbp": null, "university": "LSE", "visa_status": null, "move_in_days": null, "asked_housing": false}'),
  (65, '+919800000013', 603, 'web', 'listing_view', 'Viewed South Kensington listings', '{}'),
  (66, '+919800000013', 602, 'web', 'listing_view', 'Viewed Paddington listings', '{}'),
  (67, '+919800000013', 576, 'whatsapp', 'message', 'ok will think about it',
    '{"city": null, "intake": "Sep 2027", "parent": false, "status": "active", "objection": null, "budget_gbp": null, "university": null, "visa_status": null, "move_in_days": null, "asked_housing": false}'),
  (68, '+919800000014', 960, 'crm', 'stage_change', 'Stage moved to applied',
    '{"stage": "applied"}'),
  (69, '+919800000014', 72, 'whatsapp', 'message', 'Please stop messaging me. I have deferred to next year.',
    '{"city": "London", "intake": "Jan 2027", "parent": false, "status": "not_interested", "objection": null, "budget_gbp": null, "university": "University of Greenwich", "visa_status": null, "move_in_days": null, "asked_housing": false}')
) as v (n, phone, hours_ago, source, type, text, fields)
order by v.n;


-- 4. Past call results ------------------------------------------------------------------------------
-- after_message is counted from the student's newest message, ago from now.
-- The first calls came 10 to 12 minutes after the message. Priya never wrote, so her booking has no wait.

insert into public.call_results
  (request_id, lead_phone, agent, result, note, reason, due_at, seen_event_id, created_at)
select 'demo-' || c.n, c.phone, l.owner, c.result, c.note, c.reason, c.at + c.due_after, m.id, c.at
from (
  select v.*, coalesce(now() - v.ago, (
    select max(e.created_at) from public.events e where e.lead_phone = v.phone and e.source = 'whatsapp'
  ) + v.after_message) as at
  from (values
    -- Booked: 2 from a counsellor, 1 from a referral
    (1,  '+919800000004', 'connected',  interval '11 minutes', null::interval, 'Worried about price. Sending rooms under 800.', null, null::interval),
    (2,  '+919800000004', 'booked',     interval '2 days', null, null, null, null),
    (3,  '+919800000002', 'booked',     null, interval '2 days', null, null, null),
    (4,  '+919800000015', 'connected',  interval '10 minutes', null, 'Wants to be near Bloomsbury.', null, null),
    (5,  '+919800000015', 'booked',     interval '5 hours', null, null, null, null),
    -- Connected, with a follow-up tomorrow
    (6,  '+919800000006', 'no_answer',  interval '12 minutes', null, null, null, interval '2 hours'),
    (7,  '+919800000006', 'connected',  null, interval '2 hours', 'Comparing UCL halls with a private room.', null, interval '26 hours'),
    -- No answer, back in about an hour and a half
    (8,  '+919800000007', 'connected',  interval '11 minutes', null, 'Spoke to her mother. Safety comes first.', null, null),
    (9,  '+919800000007', 'no_answer',  null, interval '30 minutes', null, null, interval '2 hours'),
    -- Call later, in about three hours
    (10, '+919800000005', 'no_answer',  interval '11 minutes', null, null, null, interval '2 hours'),
    (11, '+919800000005', 'call_later', null, interval '1 hour', 'In class now.', null, interval '4 hours'),
    -- Lost
    (12, '+919800000012', 'lost',       interval '20 minutes', null, null, 'booked_elsewhere', null)
  ) as v (n, phone, result, after_message, ago, note, reason, due_after)
) c
join public.leads l on l.phone = c.phone
left join lateral (
  select max(e.id) as id from public.events e where e.lead_phone = c.phone and e.source = 'whatsapp'
) m on true
order by c.at, c.n;

-- Put each lead in the tab of its last result.
update public.leads l set
  queue_status = r.result,
  queue_due_at = r.due_at,
  queue_no_answers = case when r.result = 'no_answer' then 1 else 0 end,
  queue_seen_event_id = r.seen_event_id,
  queue_result_id = r.id
from (
  select distinct on (c.lead_phone) c.* from public.call_results c order by c.lead_phone, c.id desc
) r
where r.lead_phone = l.phone;


-- 5. Check before saving ----------------------------------------------------------------------------
-- If anything is off, this stops the run and nothing changes.

do $$
begin
  if (select count(*) from public.leads) <> 15
     or (select count(*) from public.events) <> 69
     or (select count(*) from public.leads where queue_status = 'booked') <> 3 then
    raise exception 'The demo data does not add up, so nothing was changed.';
  end if;
end
$$;

commit;

-- You should see 15, 69 and 3.
select
  (select count(*) from public.leads) as leads,
  (select count(*) from public.events) as events,
  (select count(*) from public.leads where queue_status = 'booked') as bookings;
