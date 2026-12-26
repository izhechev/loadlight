begin;
do $$
declare
  uid uuid := gen_random_uuid();
  token text := gen_random_uuid()::text;
  target uuid;
  args jsonb;
  response jsonb;
  following uuid;
begin
  insert into auth.users(id) values(uid);
  insert into public.profiles(id) values(uid) on conflict do nothing;
  insert into loadlight_private.connector_grants(owner_id,access_hash,access_until)
    values(uid,sha256(convert_to(token,'UTF8')),now()+interval '1 minute');
  response:=public.ll_connector('add_task',token,'{"name":"Repeat test","todoist_id":"qa","repeat_rule":"every day ending 2030-01-04","recurring":"daily","start_date":"2030-01-03T22:00","deadline":"2030-01-03","reminder_minutes":11}');
  target:=(response->>'id')::uuid;
  args:=jsonb_build_object('id',target,'expected_start','2030-01-03T22:00:00Z','expected_deadline','2030-01-03T23:59:59.999Z','time_zone','Europe/Sofia');
  if not (public.ll_connector('read_occurrence',token,args||'{"expected_start":null}') ? 'error')
    then raise exception 'Stale date'; end if;
  response:=public.ll_connector('read_occurrence',token,args);
  args:=args||jsonb_build_object('snapshot',response->'snapshot','next','2030-01-04T22:00Z');
  if not (public.ll_connector('complete_recurring_task',token,args||'{"snapshot":{}}') ? 'error')
    then raise exception 'Changed rule'; end if;
  response:=public.ll_connector('complete_recurring_task',token,args);
  following:=(response->>'next_id')::uuid;
  if not exists(select from public.tasks where user_id=uid and id=following and status='active' and recurring='daily'
    and reminder_minutes=11 and todoist_id='qa' and start_date='2030-01-04T22:00Z' and deadline='2030-01-04T23:59:59.999Z')
    then raise exception 'Invalid successor %',response; end if;
  if (public.ll_connector('complete_recurring_task',token,args)->>'status') is distinct from 'already_completed'
    or (select count(*) from public.tasks where user_id=uid)<>2
    or not exists(select from public.tasks where id=target and status='completed' and completed_at is not null)
    then raise exception 'Duplicate or missing completion'; end if;
  args:=jsonb_build_object('id',following,'expected_start',response->'next_start','expected_deadline',response->'next_deadline','time_zone','Europe/Sofia');
  response:=public.ll_connector('read_occurrence',token,args);
  response:=public.ll_connector('complete_recurring_task',token,args||jsonb_build_object('snapshot',response->'snapshot','next',null));
  if (select count(*) from public.tasks where user_id=uid and status='completed')<>2
    or exists(select from public.tasks where user_id=uid and status='active') then raise exception 'End date'; end if;
end $$;
rollback;
