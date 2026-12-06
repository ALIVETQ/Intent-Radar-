-- Reference copy. These tables already exist in the Supabase project.

create table leads (
  id uuid primary key default gen_random_uuid(),
  name text, phone text unique not null, city text,
  course text, university text, intake text,
  crm_stage text default 'new', owner text,
  created_at timestamptz default now()
);

create table events (
  id bigint generated always as identity primary key,
  lead_phone text references leads(phone),
  source text check (source in ('web','call','whatsapp','crm')),
  type text, text text, fields jsonb default '{}',
  created_at timestamptz default now()
);

-- RLS is enabled on both tables with open demo policies for role anon.
-- This is deliberate for a one-day demo with fake data. Never store real personal data here.
