-- CheckFirst Supabase Schema (Free Tier Compatible + Row Level Security)
-- Run this in your Supabase SQL Editor when enabling cloud sync across reinstalls.

create extension if not exists pgcrypto;

-- 1. User profiles synced automatically on Email or Google OAuth signup
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  email text,
  full_name text,
  preferred_theme text default 'atelier-ivory',
  updated_at_utc timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can view own profile"
  on public.profiles for select using (auth.uid() = id);
create policy "Users can insert own profile"
  on public.profiles for insert with check (auth.uid() = id);
create policy "Users can update own profile"
  on public.profiles for update using (auth.uid() = id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1))
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Vault Documents (#4)
create table if not exists public.documents (
  id text not null,
  user_id uuid references auth.users on delete cascade not null,
  schema_version integer not null default 1,
  doc_type text not null,
  title text not null,
  merchant text,
  raw_text text not null default '',
  pinned boolean not null default false,
  tags_json jsonb not null default '[]'::jsonb,
  amount_minor bigint,
  currency text not null default 'INR',
  doc_date_utc timestamptz,
  created_at_utc timestamptz not null,
  updated_at_utc timestamptz not null,
  deleted_at_utc timestamptz,
  primary key (user_id, id)
);

alter table public.documents enable row level security;

create policy "Users manage own documents"
  on public.documents for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3. Radar Deadlines (#2)
create table if not exists public.deadlines (
  id text not null,
  user_id uuid references auth.users on delete cascade not null,
  schema_version integer not null default 1,
  document_id text,
  deadline_type text not null,
  title text not null,
  merchant text,
  amount_minor bigint,
  currency text not null default 'INR',
  billing_cycle text not null default 'once',
  due_at_utc timestamptz not null,
  remind_offsets_json jsonb not null default '[-172800, -14400]'::jsonb,
  status text not null default 'active',
  created_at_utc timestamptz not null,
  updated_at_utc timestamptz not null,
  deleted_at_utc timestamptz,
  primary key (user_id, id)
);

alter table public.deadlines enable row level security;

create policy "Users manage own deadlines"
  on public.deadlines for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Check History Log (#7)
create table if not exists public.check_history (
  id text not null,
  user_id uuid references auth.users on delete cascade not null,
  kind text not null,
  risk_level text not null,
  score integer not null,
  headline text not null,
  summary text not null,
  snippet text not null,
  full_text text,
  analyzed_at_utc timestamptz not null,
  deleted_at_utc timestamptz,
  primary key (user_id, id)
);

alter table public.check_history enable row level security;

create policy "Users manage own check history"
  on public.check_history for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
