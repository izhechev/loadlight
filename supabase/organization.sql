begin;
create table if not exists public.task_organization (
 owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 entries jsonb not null default '[]' check(jsonb_typeof(entries)='array'),
 revision integer not null default 0
);
alter table public.task_organization enable row level security;
revoke all on public.task_organization from public,anon,authenticated;
grant select,insert,update on public.task_organization to authenticated;
drop policy if exists own_organization on public.task_organization;
create policy own_organization on public.task_organization for all to authenticated
using (owner_id=auth.uid()) with check(owner_id=auth.uid());

create or replace function public.save_organization(previous_revision int, catalog jsonb, patches jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare affected int;
begin
 insert into public.task_organization(owner_id) values(auth.uid()) on conflict do nothing;
 update public.task_organization set entries=catalog, revision=revision+1
 where owner_id=auth.uid() and revision=previous_revision;
 if not found then raise exception 'Catalog has changed'; end if;
 update public.tasks t set import_details=p.after_edit
 from jsonb_to_recordset(patches) p(id uuid,before_edit jsonb,after_edit jsonb)
 where t.id=p.id and t.user_id=auth.uid() and t.import_details=p.before_edit;
 get diagnostics affected=row_count;
 if affected<>jsonb_array_length(patches) then raise exception 'Task has changed'; end if;
end $$;
revoke all on function public.save_organization from public,anon;
grant execute on function public.save_organization to authenticated;
commit;
