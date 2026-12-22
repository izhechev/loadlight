-- Run after push.sql in an isolated test database. All changes roll back.
begin;
do $$
declare
 uid uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
 url text:='https://web.push.apple.com/'||gen_random_uuid();
 ticket uuid:=gen_random_uuid();
 payload jsonb;
 wall timestamp:=(now()+interval '10 minutes') at time zone 'Europe/Vienna';
begin
 insert into auth.users(id) values(uid),(other_id);
 insert into public.profiles(id) values(uid),(other_id) on conflict do nothing;
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.ll_device('enable',url,jsonb_build_object('auth',repeat('A',22),'p256dh',repeat('B',87)),'Europe/Vienna',15);
 perform set_config('request.jwt.claim.sub',other_id::text,true);
 if public.ll_device('status',url) is not null then raise exception 'Wrong owner'; end if;
 insert into public.tasks(user_id,name,deadline,status,snoozed_until) values
 (uid,'Only due',wall at time zone 'UTC','active',null),
 (other_id,'Other',wall at time zone 'UTC','active',null),
 (uid,'Completed',wall at time zone 'UTC','completed',null),
 (uid,'Archived',wall at time zone 'UTC','archived',null),
 (uid,'Snoozed',wall at time zone 'UTC','active',now()+interval '20 minutes'),
 (uid,'Later',(wall+interval '1 hour') at time zone 'UTC','active',null),
 (uid,'Date only',(wall::date+time '23:59:59.999') at time zone 'UTC','active',null);
 insert into public.tasks(user_id,name,start_date,deadline) values
 (uid,'Start only',wall at time zone 'UTC',null),
 (uid,'Same time',wall at time zone 'UTC',wall at time zone 'UTC'),
 (uid,'Both',wall at time zone 'UTC',(wall+interval '2 minutes') at time zone 'UTC'),
 (uid,'No clock',wall::date at time zone 'UTC',null);
 insert into loadlight_private.wakeups(digest) values(sha256(convert_to(ticket::text,'UTF8')));
 payload:=public.ll_claim_push(ticket);
 if jsonb_array_length(payload) is distinct from 5
   or (select count(*) from jsonb_array_elements(payload) x where x->>'kind'='start')<>2
   or (select count(*) from jsonb_array_elements(payload) x where x->>'name'='Same time')<>1
   or (select count(*) from jsonb_array_elements(payload) x where x->>'name'='Both')<>2 then raise exception 'Wrong reminder'; end if;
 if public.ll_claim_push(ticket) is not null then raise exception 'Ticket replay'; end if;
 if exists(select from loadlight_private.due_push) then raise exception 'Duplicate reminder'; end if;
 perform public.ll_finish_push(jsonb_build_array(jsonb_build_object('receipt',payload->0->>'receipt','gone',true)));
 if exists(select from loadlight_private.devices where owner_id=uid) then raise exception 'Expired device retained'; end if;
end $$;
rollback;
