-- SubWatch backend schema (Supabase / Postgres)
-- Run this in the Supabase SQL editor once.

create table if not exists public.subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  cost        numeric(12,2) not null check (cost >= 0),
  currency    text not null default 'INR' check (currency in ('INR','USD','EUR','GBP')),
  cycle       text not null default 'monthly'
              check (cycle in ('weekly','monthly','quarterly','halfyearly','yearly')),
  renewal_date date not null,
  category    text not null default 'Other',
  cancel_url  text,
  notes       text check (char_length(notes) <= 140),
  is_trial    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.price_flags (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  sub_id      uuid references public.subscriptions(id) on delete cascade,
  name        text not null,
  old_price   numeric(12,2) not null,
  new_price   numeric(12,2) not null,
  flagged_at  date not null default current_date
);

create table if not exists public.reminder_prefs (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  email       text,
  remind_days integer not null default 3 check (remind_days between 0 and 30),
  updated_at  timestamptz not null default now()
);

-- Row Level Security: users only ever see their own rows
alter table public.subscriptions enable row level security;
alter table public.price_flags   enable row level security;
alter table public.reminder_prefs enable row level security;

create policy "own subs" on public.subscriptions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own flags" on public.price_flags
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own prefs" on public.reminder_prefs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists idx_subs_user_renewal on public.subscriptions(user_id, renewal_date);
