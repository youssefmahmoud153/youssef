-- Run this once in Supabase SQL Editor (https://supabase.com/dashboard -> SQL Editor)

create table if not exists public.pmo_projects (
  id text primary key,
  portal_token text unique not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_pmo_projects_updated_at
  on public.pmo_projects (updated_at desc);

-- Create public storage bucket for MoM / BRD / Blueprint / Client Data files
insert into storage.buckets (id, name, public)
values ('pmo-files', 'pmo-files', true)
on conflict (id) do nothing;
