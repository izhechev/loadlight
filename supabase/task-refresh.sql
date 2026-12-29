begin;
-- Publish a per-account change marker, never task content.
create table if not exists public.task_refresh (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null default gen_random_uuid()
);
alter table public.task_refresh enable row level security;
revoke all on public.task_refresh from public, anon, authenticated;
grant select on public.task_refresh to authenticated;
drop policy if exists read_own_revision on public.task_refresh;
create policy read_own_revision on public.task_refresh for select to authenticated
  using ((select auth.uid()) = user_id);

create or replace function loadlight_private.bump_task_revision()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.task_refresh(user_id)
    select id from auth.users where id = case when tg_op='DELETE' then old.user_id else new.user_id end
    on conflict(user_id) do update set revision=excluded.revision;
  return null;
end $$;
revoke all on function loadlight_private.bump_task_revision() from public, anon, authenticated;
create or replace trigger loadlight_task_refresh after insert or update or delete on public.tasks
  for each row execute function loadlight_private.bump_task_revision();

do $$
begin
  if not exists (select from pg_publication_tables where pubname='supabase_realtime'
    and schemaname='public' and tablename='task_refresh') then
    alter publication supabase_realtime add table public.task_refresh;
  end if;
end $$;
commit;
