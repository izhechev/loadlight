begin;
alter table public.tasks add column if not exists reminder_minutes integer check (reminder_minutes between 0 and 10080);
create extension if not exists pg_cron;
create extension if not exists pg_net;
create schema if not exists loadlight_private;
create table if not exists loadlight_private.devices (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users on delete cascade,
 endpoint text unique not null,
 keys jsonb not null,
 zone text not null,
 minutes int not null
);
alter table loadlight_private.devices drop constraint if exists devices_minutes_check;
alter table loadlight_private.devices add constraint devices_minutes_check check(minutes between 1 and 10080);
create table if not exists loadlight_private.deliveries (
 device uuid references loadlight_private.devices on delete cascade,
 task uuid references public.tasks on delete cascade,
 due timestamptz not null,
 retry timestamptz,
 receipt uuid unique,
 primary key(device,task,due)
);
create table if not exists loadlight_private.wakeups (
 digest bytea primary key, created timestamptz not null default now()
);
alter table loadlight_private.devices enable row level security;
alter table loadlight_private.deliveries enable row level security;
alter table loadlight_private.wakeups enable row level security;
revoke all on loadlight_private.devices,loadlight_private.deliveries,loadlight_private.wakeups from public,anon,authenticated;

create or replace function public.ll_device(action text, url text, keys_in jsonb default null, zone_in text default null, lead int default null)
returns int language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); n int;
begin
 if uid is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'Sign in'; end if;
 if action='disable' then
   delete from loadlight_private.devices where owner_id=uid and endpoint=url;
   return 0;
 elsif action='enable' then
   if length(url)>2048 or url !~ '^https://([a-z0-9-]+[.])*push[.]apple[.]com/[^[:space:]]+$'
     or coalesce(keys_in->>'auth','') !~ '^[A-Za-z0-9_-]{22}$'
     or coalesce(keys_in->>'p256dh','') !~ '^[A-Za-z0-9_-]{87}$'
     or not exists(select from pg_timezone_names where name=zone_in)
     then raise exception 'Invalid subscription'; end if;
   if (select count(*) from loadlight_private.devices where owner_id=uid and endpoint<>url)>=10 then raise exception 'Device limit'; end if;
   insert into loadlight_private.devices as d(owner_id,endpoint,keys,zone,minutes)
   values(uid,url,jsonb_build_object('auth',keys_in->>'auth','p256dh',keys_in->>'p256dh'),zone_in,lead)
   on conflict(endpoint) do update set keys=excluded.keys,zone=zone_in,minutes=lead where d.owner_id=uid;
   if not found then raise exception 'Device already linked'; end if;
 end if;
 select minutes into n from loadlight_private.devices where owner_id=uid and endpoint=url;
 return n;
end $$;
revoke all on function public.ll_device from public,anon;
grant execute on function public.ll_device to authenticated;

-- The app stores the entered clock time in the UTC fields of each timestamp.
create or replace view loadlight_private.due_push as
select d.id device,t.id task,e.due,t.name,d.endpoint,d.keys,d.zone,
 (e.due at time zone 'UTC') at time zone d.zone as instant,e.kind
from loadlight_private.devices d join public.tasks t on t.user_id=d.owner_id
cross join lateral (
 select t.deadline as due,'deadline'::text as kind
 union all
 select t.start_date,'start' where t.start_date is distinct from t.deadline
) e
left join loadlight_private.deliveries s on s.device=d.id and s.task=t.id and s.due=e.due
where t.status='active' and not t.inbox and (t.snoozed_until is null or t.snoozed_until<=now())
 and (e.due at time zone 'UTC')::time not in ('00:00','23:59:59.999')
 and (e.due at time zone 'UTC') at time zone d.zone > now()
 and (e.due at time zone 'UTC') at time zone d.zone <= now()+make_interval(mins=>coalesce(t.reminder_minutes,d.minutes))
 and (s.device is null or s.retry<=now());
revoke all on loadlight_private.due_push from public,anon,authenticated;

create or replace function loadlight_private.wake_push() returns void
language plpgsql set search_path='' as $$
declare ticket text:=gen_random_uuid()::text;
begin
 delete from loadlight_private.wakeups where created<now()-interval '2 minutes';
 delete from loadlight_private.deliveries where due<now()-interval '3 days';
 if exists(select from loadlight_private.due_push) then
   insert into loadlight_private.wakeups(digest) values(sha256(convert_to(ticket,'UTF8')));
   perform net.http_post(url:='https://loadlight.vercel.app/api/push/dispatch',
    body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=25000);
 end if;
end $$;
revoke all on function loadlight_private.wake_push from public,anon,authenticated;

create or replace function public.ll_claim_push(ticket uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 delete from loadlight_private.wakeups where digest=sha256(convert_to(ticket::text,'UTF8')) and created>now()-interval '2 minutes';
 if not found then return null; end if;
 with pending as materialized (select * from loadlight_private.due_push order by instant limit 40),
 claimed as (
  insert into loadlight_private.deliveries as s(device,task,due,retry,receipt)
  select device,task,due,now()+interval '90 seconds',gen_random_uuid() from pending
  on conflict(device,task,due) do update set retry=excluded.retry,receipt=excluded.receipt where s.retry<=now()
  returning device,task,due,receipt
 )
 select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('receipt',c.receipt)),'[]') into result
 from pending p join claimed c using(device,task,due);
 return result;
end $$;
create or replace function public.ll_finish_push(results jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 delete from loadlight_private.devices d using loadlight_private.deliveries s,
 jsonb_to_recordset(results) r(receipt uuid,gone boolean)
 where s.device=d.id and s.receipt=r.receipt and r.gone;
 update loadlight_private.deliveries s set retry=null,receipt=null
 from jsonb_to_recordset(results) r(receipt uuid) where s.receipt=r.receipt;
end $$;
revoke all on function public.ll_claim_push,public.ll_finish_push from public;
grant execute on function public.ll_claim_push,public.ll_finish_push to anon;
select cron.schedule('loadlight-push','* * * * *','select loadlight_private.wake_push()');
alter table loadlight_private.devices add column if not exists last_test timestamptz;
create or replace function public.ll_test_device(url text)
returns jsonb language sql security definer set search_path='' as $$
 update loadlight_private.devices set last_test=now()
 where owner_id=auth.uid() and endpoint=url and (last_test is null or last_test<now()-interval '1 minute')
 returning jsonb_build_object('endpoint',endpoint,'keys',keys)
$$;
revoke all on function public.ll_test_device from public,anon;
grant execute on function public.ll_test_device to authenticated;
commit;

begin;
create or replace function public.ll_test_iphone()
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); target text; devices_count int;
begin
  if uid is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'Sign in'; end if;
  select count(*),min(endpoint) into devices_count,target from loadlight_private.devices where owner_id=uid;
  if devices_count<>1 then return jsonb_build_object('count',devices_count); end if;
  return public.ll_test_device(target);
end $$;
revoke all on function public.ll_test_iphone() from public,anon;
grant execute on function public.ll_test_iphone() to authenticated;
commit;
