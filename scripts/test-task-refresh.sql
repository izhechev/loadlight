begin;
do $$
declare
  owner uuid:=gen_random_uuid();
  other_user uuid:=gen_random_uuid();
  target uuid;
  previous uuid;
begin
  insert into auth.users(id) values(owner),(other_user);
  insert into public.profiles(id) values(owner),(other_user) on conflict do nothing;
  insert into public.tasks(user_id,name) values(owner,'Test marker') returning id into target;
  select revision into strict previous from public.task_refresh where user_id=owner;
  update public.tasks set start_date='2031-02-01' where id=target;
  if previous is not distinct from (select revision from public.task_refresh where user_id=owner) then raise exception 'Move missed'; end if;
  select revision into previous from public.task_refresh where user_id=owner;
  update public.tasks set status='archived' where id=target;
  if previous is not distinct from (select revision from public.task_refresh where user_id=owner) then raise exception 'Archive missed'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  set local role authenticated;
  if (select count(*) from public.task_refresh) <> 1 then raise exception 'Own revision missing'; end if;
  perform set_config('request.jwt.claim.sub',other_user::text,true);
  if exists(select from public.task_refresh) then raise exception 'Other account exposed'; end if;
  if has_table_privilege('authenticated','public.task_refresh','UPDATE') then raise exception 'Client write access'; end if;
end $$;
rollback;
