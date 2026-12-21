begin;
create schema if not exists loadlight_private;
create table if not exists loadlight_private.connector_grants (
  owner_id uuid not null references auth.users(id) on delete cascade,
  code_hash bytea unique, challenge text,
  access_hash bytea unique, refresh_hash bytea unique,
  expires timestamptz not null default now() + interval '3 minutes',
  access_until timestamptz
);
alter table loadlight_private.connector_grants enable row level security;
revoke all on loadlight_private.connector_grants from public, anon, authenticated;

-- One public OAuth client, one fixed callback and one resource. Never accept a caller-supplied owner.
create or replace function public.ll_connector(op text, credential text, args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
  digest bytea := sha256(convert_to(credential,'UTF8'));
  a text := gen_random_uuid()::text || gen_random_uuid()::text;
  r text := gen_random_uuid()::text || gen_random_uuid()::text;
  result jsonb;
  task_id uuid;
begin
  if op in ('authorize','disconnect') then
    uid := auth.uid();
    if uid is null or coalesce(auth.jwt()->>'is_anonymous','false') = 'true' then return null; end if;
    delete from loadlight_private.connector_grants where owner_id=uid and (op='disconnect' or expires<=now());
    if op='disconnect' then return 'true'; end if;
    if credential is null or credential !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
    insert into loadlight_private.connector_grants(owner_id,code_hash,challenge)
      values(uid,sha256(convert_to(a,'UTF8')),credential);
    return to_jsonb(a);
  end if;
  if op in ('authorization_code','refresh_token') then
    update loadlight_private.connector_grants set
      code_hash=null, challenge=null, access_hash=sha256(convert_to(a,'UTF8')),
      refresh_hash=sha256(convert_to(r,'UTF8')),access_until=now()+interval '1 hour',
      expires=case when op='authorization_code' then now()+interval '30 days' else expires end
    where expires>now() and (
      (op='refresh_token' and refresh_hash=digest) or
      (op='authorization_code' and code_hash=digest and args->>'verifier' ~ '^[A-Za-z0-9._~-]{43,128}$'
       and challenge=translate(encode(sha256(convert_to(args->>'verifier','UTF8')),'base64'),'+/=','-_')))
    returning owner_id into uid;
    if uid is null then return null; end if;
    return jsonb_build_object('access_token',a,'refresh_token',r,'expires_in',3600,'token_type','Bearer','scope','tasks');
  end if;
  select owner_id into uid from loadlight_private.connector_grants
    where access_hash=digest and access_until>now() and expires>now();
  if uid is null then return null; end if;
  if op='list_tasks' then
    select coalesce(jsonb_agg(t),'[]') into result from (
      select id,name,deadline,start_date,estimated_minutes,priority,recurring
      from public.tasks where user_id=uid and status='active'
      order by deadline nulls last,id limit 100 offset greatest(0,(args->>'offset')::int)
    ) t;
    return jsonb_build_object('tasks',result);
  elsif op='add_task' then
    if coalesce(length(trim(args->>'name')),0) not between 1 and 200
      or (args->>'estimated_minutes')::int not between 1 and 10080 then raise exception 'Invalid task'; end if;
    insert into public.tasks(user_id,name,deadline,estimated_minutes)
      values(uid,trim(args->>'name'),(args->>'deadline')::timestamptz,(args->>'estimated_minutes')::int)
      returning id into task_id;
  elsif op='complete_task' then
    update public.tasks set status='completed',completed_at=now()
      where user_id=uid and id=(args->>'id')::uuid and status='active'
      and recurring='none' and recurring_days is null and recurring_hours is null returning id into task_id;
    if task_id is null then return '{"error":"No active one-time task found. Complete recurring tasks in LoadLight."}'; end if;
  elsif op='delete_task' then
    update public.tasks set status='archived'
      where user_id=uid and id=(args->>'id')::uuid and status='active'
      returning id into task_id;
    if task_id is null then
      select id into task_id from public.tasks
        where user_id=uid and id=(args->>'id')::uuid and status='archived';
    end if;
    if task_id is null then return '{"error":"No active task found."}'; end if;
    return jsonb_build_object('id',task_id,'status','archived');
  else
    raise exception 'Unknown operation';
  end if;
  return jsonb_build_object('id',task_id,'status',case when op='add_task' then 'active' else 'completed' end);
end $$;
revoke all on function public.ll_connector(text,text,jsonb) from public;
grant execute on function public.ll_connector(text,text,jsonb) to anon,authenticated;
commit;
