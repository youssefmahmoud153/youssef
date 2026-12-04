-- Run once in Supabase SQL Editor
create table if not exists public.pmo_projects (
  id text primary key,
  portal_token text unique not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists idx_pmo_projects_updated_at on public.pmo_projects (updated_at desc);

create table if not exists public.pmo_users (
  id text primary key,
  email text unique not null,
  data jsonb not null
);

grant all on table public.pmo_projects to service_role;
grant all on table public.pmo_users to service_role;

insert into storage.buckets (id, name, public)
values ('pmo-files', 'pmo-files', true)
on conflict (id) do nothing;
