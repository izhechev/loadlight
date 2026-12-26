begin;
do $$
declare
  uid uuid := gen_random_uuid();
  token text := gen_random_uuid()::text;
  target uuid;
  args jsonb;
  response jsonb;
begin
  insert into auth.users(id) values(uid);
  insert into public.profiles(id) values(uid) on conflict do nothing;
  insert into loadlight_private.connector_grants(owner_id,access_hash,access_until)
    values(uid,sha256(convert_to(token,'UTF8')),now()+interval '1 minute');
  response:=public.ll_connector('add_task',token,'{"name":"Reschedule test","recurring":"daily","start_date":"2030-01-03T08:30","reminder_minutes":11}');
  target:=(response->>'id')::uuid;
  args:=jsonb_build_object('id',target,'expected_start','2030-01-03T08:30:00Z','expected_deadline',null,
    'start_date','2030-01-04T09:30','deadline','2030-01-04');
  response:=public.ll_connector('reschedule_task',token,args);
  if not exists(select from public.tasks where id=target and recurring='daily' and reminder_minutes=11
    and start_date='2030-01-04T09:30Z' and deadline='2030-01-04T23:59:59.999Z')
    then raise exception 'Invalid move %',response; end if;
  if not (public.ll_connector('reschedule_task',token,args) ? 'error') then raise exception 'Stale write'; end if;
  args:=jsonb_build_object('id',target,'expected_start',response->'start_date','expected_deadline',response->'deadline');
  if not (public.ll_connector('reschedule_task',token,args||'{"start_date":null,"deadline":null}') ? 'error')
    then raise exception 'Missing repeat anchor'; end if;
  if not (public.ll_connector('reschedule_task',token,args||'{"deadline":"2030-01-02"}') ? 'error')
    then raise exception 'Inverted dates'; end if;
  response:=public.ll_connector('reschedule_task',token,args||'{"deadline":null}');
  if response->>'deadline' is not null or response->'start_date' is distinct from args->'expected_start'
    then raise exception 'Partial edit'; end if;
  update public.tasks set status='completed',completed_at=now() where id=target;
  if not (public.ll_connector('reschedule_task',token,args||'{"expected_deadline":null,"start_date":"2030-01-05"}') ? 'error')
    then raise exception 'Changed completed task'; end if;
end $$;
rollback;
