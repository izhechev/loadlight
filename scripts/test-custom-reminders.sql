-- Only synthetic rows. No push request is dispatched.
begin;
do $$
declare
  uid uuid := gen_random_uuid();
  token text := gen_random_uuid()::text;
  target uuid;
  local_due timestamp := (now() at time zone 'UTC') + interval '20 minutes';
  response jsonb;
  lead int;
begin
  if local_due::time='00:00' then local_due:=local_due+interval '1 second'; end if;
  insert into auth.users(id) values(uid);
  insert into public.profiles(id) values(uid) on conflict do nothing;
  perform set_config('request.jwt.claim.sub',uid::text,true);
  insert into loadlight_private.connector_grants(owner_id,access_hash,access_until)
    values(uid,sha256(convert_to(token,'UTF8')),now()+interval '1 minute');
  perform public.ll_device('enable','https://web.push.apple.com/'||uid,
    jsonb_build_object('auth',repeat('A',22),'p256dh',repeat('B',87)),'UTC',23);
  response:=public.ll_connector('add_task',token,jsonb_build_object('name','Test','recurring','daily',
    'start_date',to_char(local_due,'YYYY-MM-DD"T"HH24:MI'),'reminder_minutes',11));
  target:=(response->>'id')::uuid;
  if target is null or exists(select from loadlight_private.due_push where task=target) then raise exception 'Early alarm'; end if;
  foreach lead in array array[37,0,null,42] loop
    response:=public.ll_connector('set_task_reminder',token,jsonb_build_object('id',target,'reminder_minutes',lead));
    if response->>'id' is distinct from target::text or
       (exists(select from loadlight_private.due_push where task=target)) is distinct from (lead is distinct from 0)
      then raise exception 'Bad override %',lead; end if;
  end loop;
  if (public.ll_connector('list_tasks',token,'{}')#>>'{tasks,0,reminder_minutes}') is distinct from '42'
    then raise exception 'Readback'; end if;
  perform public.ll_repeat(target,(local_due + interval '1 day') at time zone 'UTC');
  if not exists(select from public.tasks where user_id=uid and status='active' and reminder_minutes=42)
    then raise exception 'Connector repeat'; end if;
  insert into public.tasks(user_id,name,deadline,recurring,reminder_minutes)
    values(uid,'Native',now()+interval '1 day','daily',31) returning id into target;
  perform public.complete_recurring_task(target, now()+interval '2 days');
  if not exists(select from public.tasks where user_id=uid and status='active' and reminder_minutes=31)
    then raise exception 'Native repeat'; end if;
end $$;
rollback;
