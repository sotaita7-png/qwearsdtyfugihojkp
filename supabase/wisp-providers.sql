-- Orbit shared Wisp provider settings. Run this in the Supabase SQL Editor.
create table if not exists public.orbit_settings (
  id text primary key check (id = 'global'),
  wisp_providers jsonb not null default '[]'::jsonb check (jsonb_typeof(wisp_providers) = 'array'),
  updated_at timestamptz not null default now()
);

-- The Orbit server uses its server-only Supabase secret key after checking
-- its own password-protected admin session. Browser roles get no access.
grant usage on schema public to service_role;
alter table public.orbit_settings enable row level security;
revoke all on table public.orbit_settings from anon, authenticated;
grant select, update on table public.orbit_settings to service_role;

insert into public.orbit_settings (id, wisp_providers)
values ('global', '[]'::jsonb)
on conflict (id) do nothing;
