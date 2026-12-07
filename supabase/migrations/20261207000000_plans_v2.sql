-- Written by Hadi's Claude (L19, #127), 2026-12-07. Hadi applies this in the Supabase SQL editor.
-- Creates the v2 plans table. The 2025 `plans` table is left untouched.
-- The 2025 schema and RLS were not in the repo, so this is rebuilt from the columns v2 uses
-- (src/domain/plan.ts) and the 2025 code. Compare with `plans` in the dashboard before applying.
-- The table name is PLANS_TABLE in src/features/plans/tables.ts.

create table if not exists public.plans_v2 (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  programs text[] not null default '{}',
  semesters jsonb not null default '[]'::jsonb,
  can_view uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  last_updated timestamptz not null default now(),
  deletion_scheduled_at timestamptz
);

create index if not exists plans_v2_user_id_last_updated_idx
  on public.plans_v2 (user_id, last_updated desc);

alter table public.plans_v2 enable row level security;
alter table public.plans_v2 force row level security;

revoke all on public.plans_v2 from anon;
grant select, insert, update, delete on public.plans_v2 to authenticated;

drop policy if exists "plans_v2 select own" on public.plans_v2;
create policy "plans_v2 select own" on public.plans_v2
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "plans_v2 insert own" on public.plans_v2;
create policy "plans_v2 insert own" on public.plans_v2
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "plans_v2 update own" on public.plans_v2;
create policy "plans_v2 update own" on public.plans_v2
  for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "plans_v2 delete own" on public.plans_v2;
create policy "plans_v2 delete own" on public.plans_v2
  for delete to authenticated using (auth.uid() = user_id);

-- Shared with the 2025 table: soft delete calls this RPC. Recreating it is a no-op if it already exists.
create or replace function public.now_plus_30_days()
returns timestamptz
language sql
stable
as $$ select now() + interval '30 days' $$;
