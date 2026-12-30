begin;
alter table public.tasks add column if not exists reminder_minutes integer check (reminder_minutes between 0 and 10080);
alter table public.tasks add column if not exists todoist_id text,
 add column if not exists import_details jsonb not null default '{}';
create unique index if not exists tasks_todoist_source on public.tasks(user_id,todoist_id);
create schema if not exists loadlight_private;
create table if not exists loadlight_private.connector_grants (
  owner_id uuid not null references auth.users(id) on delete cascade,
  code_hash bytea unique, challenge text,
  access_hash bytea unique, refresh_hash bytea unique,
  expires timestamptz not null default now() + interval '3 minutes',
  access_until timestamptz
);
alter table loadlight_private.connector_grants add column if not exists client_id text not null default 'loadlight-chatgpt'
  check (client_id in ('loadlight-chatgpt','loadlight-claude'));
alter table loadlight_private.connector_grants enable row level security;
revoke all on loadlight_private.connector_grants from public, anon, authenticated;

-- Only the authenticated connector dispatcher supplies the owner.
create or replace function loadlight_private.sync_schedules(owner uuid, payload jsonb, apply_changes boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  zone_name text := payload->>'time_zone';
  entry jsonb;
  source_id text;
  raw_due text;
  previous timestamptz;
  proposed timestamptz;
  current_task public.tasks;
  outcome text;
  results jsonb := '[]';
begin
  if jsonb_typeof(payload->'schedules') is distinct from 'array'
    or jsonb_array_length(payload->'schedules') not between 1 and 50
    or not exists(select 1 from pg_timezone_names where name=zone_name)
    or exists(select 1 from jsonb_array_elements(payload->'schedules') e group by e->>'todoist_id' having count(*)>1)
  then return '{"error":"Invalid time zone, batch size or duplicate ID"}'; end if;

  for entry in select value from jsonb_array_elements(payload->'schedules') order by value->>'todoist_id' loop
    source_id := entry->>'todoist_id';
    raw_due := entry->>'due_date';
    if not (entry ?& array['todoist_id','due_date','expected_start'])
      or coalesce(source_id,'') !~ '^[A-Za-z0-9_-]{1,100}$'
      or (raw_due is not null and raw_due !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})?)?$')
    then raise exception 'Invalid schedule'; end if;
    previous := (entry->>'expected_start')::timestamptz;
    -- LoadLight encodes the intended wall clock in UTC columns.
    proposed := (case when raw_due ~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
      then raw_due::timestamptz at time zone zone_name
      else raw_due::timestamp end) at time zone 'UTC';
    select * into current_task from public.tasks
      where user_id=owner and todoist_id=source_id and status='active';
    if not found then outcome := 'not_active_or_missing';
    elsif current_task.start_date is not distinct from proposed then outcome := 'unchanged';
    elsif current_task.start_date is distinct from previous then outcome := 'conflict';
    elsif proposed is null and (current_task.recurring<>'none' or current_task.import_details ? 'repeat_rule'
      or current_task.recurring_days is not null or current_task.recurring_hours is not null)
      then outcome := 'repeat_requires_schedule';
    elsif apply_changes then
      update public.tasks set start_date=proposed where user_id=owner and id=current_task.id
        and status='active' and todoist_id=source_id and start_date is not distinct from previous
        and recurring is not distinct from current_task.recurring and import_details is not distinct from current_task.import_details;
      outcome := case when found then 'updated' else 'conflict' end;
    else outcome := 'ready'; end if;
    results := results || jsonb_build_object('todoist_id',source_id,'status',outcome,
      'before',current_task.start_date,'proposed',proposed);
  end loop;
  return jsonb_build_object('results',results);
end $$;
revoke all on function loadlight_private.sync_schedules(uuid,jsonb,boolean) from public,anon,authenticated;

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
  batch jsonb;
  item jsonb;
  cadence text;
  source_id text;
  outcome text;
  seen text[] := '{}';
  original public.tasks%rowtype;
  repeat_delta interval;
  repeat_anchor timestamptz;
  new_start timestamptz;
  new_due timestamptz;
  workload_zone text;
  workload_date date;
  candidates jsonb;
begin
  if op in ('authorize','disconnect') then
    uid := auth.uid();
    if uid is null or coalesce(auth.jwt()->>'is_anonymous','false') = 'true' then return null; end if;
    delete from loadlight_private.connector_grants where owner_id=uid and (op='disconnect' or expires<=now());
    if op='disconnect' then return 'true'; end if;
    if credential is null or credential !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
    insert into loadlight_private.connector_grants(owner_id,code_hash,challenge,client_id)
      values(uid,sha256(convert_to(a,'UTF8')),credential,coalesce(args->>'client_id','loadlight-chatgpt'));
    return to_jsonb(a);
  end if;
  if op in ('authorization_code','refresh_token') then
    update loadlight_private.connector_grants set
      code_hash=null, challenge=null, access_hash=sha256(convert_to(a,'UTF8')),
      refresh_hash=sha256(convert_to(r,'UTF8')),access_until=now()+interval '1 hour',
      expires=case when op='authorization_code' then now()+interval '30 days' else expires end
    where client_id=coalesce(args->>'client_id','loadlight-chatgpt') and expires>now() and (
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
      select a.id,a.name,a.deadline,a.start_date,a.reminder_minutes,a.estimated_minutes,a.priority,a.recurring,a.recurring_days,a.recurring_hours,
        a.notes as description,a.todoist_id,a.import_details,p.id as parent_task_id
      from public.tasks a left join public.tasks p on p.user_id=uid and (
        p.id::text=a.import_details->>'parent_task_id' or
        (not (a.import_details ? 'parent_task_id') and p.todoist_id=a.import_details->>'parent_id'))
      where a.user_id=uid and a.status='active'
      order by a.deadline nulls last,a.id limit 100 offset greatest(0,(args->>'offset')::int)
    ) t;
    if coalesce((args->>'offset')::int,0) <= 0 then
      workload_zone := args->>'time_zone';
      if workload_zone is null and to_regclass('loadlight_private.devices') is not null then
        select min(zone) into workload_zone from loadlight_private.devices where owner_id=uid having count(distinct zone)=1;
      end if;
      workload_zone := coalesce(workload_zone,'UTC');
      if not exists(select from pg_timezone_names where name=workload_zone) then return '{"error":"Invalid time zone"}'; end if;
      workload_date := (now() at time zone workload_zone)::date;
      select coalesce(jsonb_agg(c),'[]') into candidates from (
        select id,name,start_date,deadline,estimated_minutes,priority,recurring,recurring_days
        from public.tasks where user_id=uid and status='active' and not inbox
          and (snoozed_until is null or snoozed_until<=now())
          and ((start_date at time zone 'UTC')::date=workload_date or (deadline at time zone 'UTC')::date<=workload_date)
        order by start_date nulls last,deadline,id
      ) c;
      return jsonb_build_object('tasks',result,'workload_input',jsonb_build_object(
        'date',workload_date,'time_zone',workload_zone,'candidates',candidates,
        'mode',coalesce((select balance_mode from public.profiles where id=uid),'average')));
    end if;
    return jsonb_build_object('tasks',result);
  elsif op in ('add_task','preview_todoist_import','import_todoist_tasks') then
    batch := case when op='add_task' then jsonb_build_array(args) else args->'tasks' end;
    if jsonb_array_length(batch) not between 1 and 50 then raise exception 'Invalid batch'; end if;
    result := '[]';
    for item in select value from jsonb_array_elements(batch) loop
      source_id := item->>'todoist_id';
      cadence := coalesce(item->>'recurring','none');
      if coalesce(length(trim(item->>'name')),0) not between 1 and 500
        or (item->>'estimated_minutes')::int not between 1 and 10080
        or (op<>'add_task' and source_id is null)
        or source_id !~ '^[A-Za-z0-9_-]{1,100}$'
        or (item->>'recurring_days')::int not between 1 and 3650
        or length(item::text)>100000 then raise exception 'Invalid task'; end if;
      task_id := null;
      select id into task_id from public.tasks where user_id=uid and todoist_id=source_id;
      if task_id is not null or source_id=any(seen) then
        outcome := 'duplicate';
      elsif (cadence='none' and (item ? 'repeat_rule' or item ? 'recurring_days'))
        or (cadence<>'none' and coalesce(item->>'start_date',item->>'deadline') is null) then
        outcome := 'unsupported_repeat';
      elsif op='preview_todoist_import' then
        outcome := 'ready';
      else
        insert into public.tasks(user_id,name,start_date,deadline,reminder_minutes,estimated_minutes,priority,notes,recurring,recurring_days,todoist_id,import_details)
        values(uid,trim(item->>'name'),
          replace(left(item->>'start_date',16),'T',' ')::timestamp at time zone 'UTC',
          case when length(item->>'deadline')=10 then (item->>'deadline')::date + time '23:59:59.999'
            else replace(left(item->>'deadline',16),'T',' ')::timestamp end at time zone 'UTC',
          (item->>'reminder_minutes')::int,(item->>'estimated_minutes')::int,coalesce((item->>'priority')::int,3),coalesce(item->>'description',''),
          cadence,(item->>'recurring_days')::int,source_id,
          (item - array['name','deadline','start_date','reminder_minutes','estimated_minutes','priority','description','recurring','recurring_days','todoist_id']) || '{"connector":true}'::jsonb)
        on conflict(user_id,todoist_id) do nothing returning id into task_id;
        outcome := case when found then 'active' else 'duplicate' end;
      end if;
      if op='add_task' then
        if outcome='unsupported_repeat' then return '{"error":"Provide a supported repeat cadence and a schedule or deadline."}'; end if;
        return jsonb_build_object('id',task_id,'status',outcome);
      end if;
      if outcome<>'unsupported_repeat' then seen:=array_append(seen,source_id); end if;
      result := result || jsonb_build_object('todoist_id',source_id,'status',outcome,'id',task_id);
    end loop;
    return jsonb_build_object('results',result);
  elsif op in ('preview_todoist_sync','sync_todoist_tasks') then
    return loadlight_private.sync_schedules(uid,args,op='sync_todoist_tasks');
  elsif op in ('read_occurrence','complete_recurring_task') then
    if not (args ?& array['expected_start','expected_deadline','time_zone'])
      or not exists(select from pg_timezone_names where name=args->>'time_zone')
      then return '{"error":"Provide original dates and a valid time zone."}'; end if;
    select * into original from public.tasks where user_id=uid and id=(args->>'id')::uuid
      and status in ('active','completed') and recurring<>'none' for update;
    if not found then return '{"error":"Recurring occurrence not found."}'; end if;
    if original.status='completed' then
      return jsonb_build_object('id',original.id,'status','already_completed','completed_at',original.completed_at);
    end if;
    if original.start_date is distinct from (args->>'expected_start')::timestamptz
      or original.deadline is distinct from (args->>'expected_deadline')::timestamptz
      then return '{"error":"Schedule changed. Check the occurrence again."}'; end if;
    repeat_anchor:=case when original.import_details ? 'repeat_rule' then coalesce(original.start_date,original.deadline)
      else coalesce(original.deadline,original.start_date) end;
    if repeat_anchor is null then return '{"error":"This repeat has no date."}'; end if;
    result:=jsonb_build_object('anchor',repeat_anchor,'rule',original.import_details->>'repeat_rule',
      'cadence',original.recurring,'days',original.recurring_days,'hours',original.recurring_hours);
    if op='read_occurrence' then
      return result || jsonb_build_object('snapshot',result,'wall_now',(now() at time zone (args->>'time_zone')) at time zone 'UTC');
    end if;
    if args->'snapshot' is distinct from result or not (args ? 'next')
      then return '{"error":"Repeat changed. Check the occurrence again."}'; end if;
    repeat_delta:=(args->>'next')::timestamptz-repeat_anchor;
    if repeat_delta<=interval '0' or (repeat_delta is null and result->>'rule' is null)
      then return '{"error":"Invalid next occurrence."}'; end if;
    new_start:=original.start_date+repeat_delta;
    new_due:=original.deadline+repeat_delta;
    if original.start_date is not null and original.import_details ? 'repeat_rule'
      and (original.deadline at time zone 'UTC')::time in ('00:00','23:59:59.999') then
      new_due:=original.deadline+((new_start at time zone 'UTC')::date-(original.start_date at time zone 'UTC')::date)*interval '1 day';
    end if;
    update public.tasks set status='completed',completed_at=now(),
      todoist_id=case when repeat_delta is null then original.todoist_id else null end
      where id=original.id and user_id=uid;
    if repeat_delta is not null then
      insert into public.tasks(user_id,name,category,life_domain,demand_type,difficulty,priority,inbox,
        start_date,deadline,reminder_minutes,estimated_minutes,notes,recurring,recurring_hours,recurring_days,steps,import_details,todoist_id)
      values(uid,original.name,original.category,original.life_domain,original.demand_type,original.difficulty,
        original.priority,original.inbox,new_start,new_due,original.reminder_minutes,original.estimated_minutes,
        original.notes,original.recurring,original.recurring_hours,original.recurring_days,
        coalesce((select jsonb_agg(step || '{"done":false}'::jsonb order by position)
          from jsonb_array_elements(original.steps) with ordinality s(step,position)), '[]'::jsonb),
        original.import_details,original.todoist_id)
      returning id into task_id;
    end if;
    return jsonb_build_object('id',original.id,'status','completed','completed_at',now(),
      'next_id',task_id,'next_start',new_start,'next_deadline',new_due,'reminder_minutes',original.reminder_minutes);
  elsif op='reschedule_task' then
    if not (args ?& array['expected_start','expected_deadline']) or not (args ?| array['start_date','deadline'])
      or exists (select from jsonb_each_text(args) e where e.key in ('start_date','deadline')
        and e.value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T([01][0-9]|2[0-3]):[0-5][0-9])?$')
      then return '{"error":"Provide original dates and at least one local date change."}'; end if;
    select * into original from public.tasks
      where user_id=uid and id=(args->>'id')::uuid and status='active' for update;
    if not found then return '{"error":"Active task not found"}'; end if;
    if original.start_date is distinct from (args->>'expected_start')::timestamptz
      or original.deadline is distinct from (args->>'expected_deadline')::timestamptz
      then return '{"error":"Schedule conflict. Read the current task before retrying."}'; end if;
    new_start := case when args ? 'start_date' then (args->>'start_date')::timestamp at time zone 'UTC'
      else original.start_date end;
    new_due := case when not (args ? 'deadline') then original.deadline
      when length(args->>'deadline')=10 then ((args->>'deadline')::date + time '23:59:59.999') at time zone 'UTC'
      else (args->>'deadline')::timestamp at time zone 'UTC' end;
    if new_start > new_due then return '{"error":"Schedule cannot follow the deadline."}'; end if;
    if new_start is null and new_due is null and (original.recurring<>'none'
      or original.recurring_days is not null or original.recurring_hours is not null)
      then return '{"error":"Recurring tasks need a schedule or deadline."}'; end if;
    update public.tasks set start_date=new_start, deadline=new_due
      where user_id=uid and id=original.id and status='active'
      returning jsonb_build_object('id',id,'start_date',start_date,'deadline',deadline,
        'reminder_minutes',reminder_minutes,'recurring',recurring) into result;
    return result;
  elsif op='set_task_reminder' then
    if not (args ? 'reminder_minutes') or jsonb_typeof(args->'reminder_minutes') not in ('number','null')
      then return '{"error":"Specify minutes or null"}'; end if;
    update public.tasks set reminder_minutes=(args->>'reminder_minutes')::int
      where user_id=uid and id=(args->>'id')::uuid and status='active'
      returning jsonb_build_object('id',id,'reminder_minutes',reminder_minutes,'start_date',start_date,'deadline',deadline) into result;
    return coalesce(result,'{"error":"Active task not found"}'::jsonb);
  elsif op='complete_task' then
    update public.tasks set status='completed',completed_at=now()
      where user_id=uid and id=(args->>'id')::uuid and status='active'
      and recurring='none' and recurring_days is null and recurring_hours is null returning id into task_id;
    if task_id is null then return '{"error":"No active one-time task found. Use complete_recurring_task for repeats."}'; end if;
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
-- Advance a connector repeat without turning a scheduled date into a deadline.
create or replace function public.ll_repeat(task_id uuid, next_date timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare original public.tasks; delta interval;
begin
 update public.tasks set status='completed',completed_at=now()
 where id=task_id and user_id=auth.uid() and status='active' and recurring<>'none'
 and import_details<>'{}'::jsonb returning * into original;
 if not found then return; end if;
 delta:=next_date-case when original.import_details ? 'repeat_rule'
   then coalesce(original.start_date,original.deadline)
   else coalesce(original.deadline,original.start_date) end;
 if delta is null or delta<=interval '0' then raise exception 'Invalid repeat date'; end if;
 insert into public.tasks(user_id,name,category,life_domain,demand_type,difficulty,priority,
   start_date,deadline,reminder_minutes,estimated_minutes,notes,recurring,recurring_hours,recurring_days,steps,import_details)
 values(original.user_id,original.name,original.category,original.life_domain,original.demand_type,
   original.difficulty,original.priority,original.start_date+delta,
   case when original.start_date is not null and original.import_details ? 'repeat_rule'
     and (original.deadline at time zone 'UTC')::time in ('00:00','23:59:59.999')
     then original.deadline+((next_date at time zone 'UTC')::date-(original.start_date at time zone 'UTC')::date)*interval '1 day'
     else original.deadline+delta end,
   original.reminder_minutes,original.estimated_minutes,original.notes,original.recurring,original.recurring_hours,original.recurring_days,
   coalesce((select jsonb_agg(step || '{"done":false}'::jsonb order by position)
     from jsonb_array_elements(original.steps) with ordinality s(step,position)), '[]'::jsonb),
   original.import_details);
end $$;
revoke all on function public.ll_repeat from public,anon;
grant execute on function public.ll_repeat to authenticated;
commit;
