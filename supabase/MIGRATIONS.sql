-- LoadLight — pending production migrations
-- Run the required blocks in the Supabase SQL editor (Dashboard → SQL Editor).
-- The blocks can also be rerun together.
-- The app degrades gracefully while these are pending, but new recurrence
-- features (every-N-days, monthly, yearly) only persist after they run.

-- ── 2026-07-04: every-N-days cadence ────────────────────────────────────────
alter table tasks add column if not exists recurring_days integer;

-- ── 2026-07-05: monthly + yearly cadences (birthdays, bills) ────────────────
alter table tasks drop constraint if exists tasks_recurring_check,
  add constraint tasks_recurring_check
  check (recurring in ('none','daily','weekly','monthly','yearly'));

-- Shared account quota for all routes that use the Gemini API.
begin;

create schema if not exists loadlight_private;

create table if not exists loadlight_private.ai_quota (
  user_id uuid primary key references auth.users (id) on delete cascade,
  started_at timestamptz not null,
  request_count integer not null check (request_count > 0)
);

alter table loadlight_private.ai_quota enable row level security;
revoke all on loadlight_private.ai_quota from public, anon, authenticated;

create or replace function loadlight_private.consume_ai_quota()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  request_time timestamptz := pg_catalog.now();
  is_allowed boolean;
begin
  if caller_id is null or auth.jwt()->>'is_anonymous' = 'true' then
    return false;
  end if;

  insert into loadlight_private.ai_quota as quota (user_id, started_at, request_count)
  values (caller_id, request_time, 1)
  on conflict (user_id) do update
    set started_at = case
          when quota.started_at + interval '10 minutes' <= excluded.started_at then excluded.started_at
          else quota.started_at
        end,
        request_count = case
          when quota.started_at + interval '10 minutes' <= excluded.started_at then 1
          else quota.request_count + 1
        end
  where quota.started_at + interval '10 minutes' <= excluded.started_at or quota.request_count < 20
  returning true into is_allowed;

  return coalesce(is_allowed, false);
end;
$$;

create or replace function public.consume_ai_quota()
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select loadlight_private.consume_ai_quota();
$$;

revoke execute on function loadlight_private.consume_ai_quota() from public, anon, authenticated;
revoke execute on function public.consume_ai_quota() from public, anon, authenticated;
grant usage on schema loadlight_private to authenticated;
grant execute on function loadlight_private.consume_ai_quota() to authenticated;
grant execute on function public.consume_ai_quota() to authenticated;

commit;

-- Store a task's checklist on its parent so a breakdown is one write.
alter table public.tasks add column if not exists steps jsonb not null default '[]'::jsonb;

-- Complete one occurrence and create the next in the same transaction.
alter table public.tasks add column if not exists reminder_minutes integer check (reminder_minutes between 0 and 10080);
create or replace function public.complete_recurring_task(task_id uuid, next_deadline timestamptz)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  original public.tasks;
begin
  update public.tasks set status = 'completed', completed_at = now()
    where id = task_id and user_id = auth.uid() and status = 'active' and recurring <> 'none'
    returning * into original;
  if not found then return; end if;
  if next_deadline is null or next_deadline <= original.deadline then
    raise exception 'Next occurrence must follow the current deadline';
  end if;
  if not exists (
    select 1 from public.tasks where user_id = original.user_id and name = original.name
      and category = original.category and recurring = original.recurring
      and status <> 'archived' and deadline = next_deadline
  ) then
    insert into public.tasks (user_id, name, category, life_domain, demand_type, difficulty, priority,
      deadline, reminder_minutes, estimated_minutes, notes, recurring, recurring_hours, recurring_days, steps)
    values (original.user_id, original.name, original.category, original.life_domain, original.demand_type,
      original.difficulty, original.priority, next_deadline, original.reminder_minutes, original.estimated_minutes, original.notes,
      original.recurring, original.recurring_hours, original.recurring_days,
      coalesce((select jsonb_agg(step || '{"done":false}'::jsonb order by position)
        from jsonb_array_elements(original.steps) with ordinality s(step, position)), '[]'::jsonb));
  end if;
end;
$$;
revoke all on function public.complete_recurring_task(uuid, timestamptz) from public, anon;
grant execute on function public.complete_recurring_task(uuid, timestamptz) to authenticated;

alter table public.tasks
  add column if not exists actual_minutes integer check (actual_minutes between 1 and 10080);

alter table public.tasks add column if not exists inbox boolean not null default false;

create or replace function public.apply_task_schedule(changes jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  requested integer;
  changed integer;
begin
  if auth.uid() is null or jsonb_typeof(changes) is distinct from 'array' then
    raise exception 'Invalid schedule request.';
  end if;
  requested := jsonb_array_length(changes);
  if requested < 1 then
    raise exception 'Invalid number of schedule changes.';
  end if;
  update public.tasks t
    set start_date = case when c.field in ('start_date', 'start_and_deadline') then c.new_time else t.start_date end,
        deadline = case when c.field in ('deadline', 'start_and_deadline') then c.new_time else t.deadline end
  from jsonb_to_recordset(changes) as c(task_id uuid, field text, new_time timestamptz,
    old_start timestamptz, old_deadline timestamptz, old_minutes integer)
  where t.id = c.task_id and t.user_id = auth.uid() and t.status = 'active' and not t.inbox
    and (t.snoozed_until is null or t.snoozed_until <= now())
    and c.new_time is not null and c.field in ('start_date', 'deadline', 'start_and_deadline')
    and t.start_date is not distinct from c.old_start
    and t.deadline is not distinct from c.old_deadline
    and t.estimated_minutes is not distinct from c.old_minutes;
  get diagnostics changed = row_count;
  if changed <> requested then
    raise exception 'The task list changed. Review the schedule again.';
  end if;
end;
$$;
revoke execute on function public.apply_task_schedule(jsonb) from public, anon;
grant execute on function public.apply_task_schedule(jsonb) to authenticated;

-- Reserve five of the existing twenty requests for actions the user starts.
begin;

create or replace function loadlight_private.consume_ai_quota(background_request boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  request_time timestamptz := pg_catalog.now();
  request_limit integer := case when background_request is false then 20 else 15 end;
  is_allowed boolean;
begin
  if caller_id is null or auth.jwt()->>'is_anonymous' = 'true' then
    return false;
  end if;

  insert into loadlight_private.ai_quota as quota (user_id, started_at, request_count)
  values (caller_id, request_time, 1)
  on conflict (user_id) do update
    set started_at = case
          when quota.started_at + interval '10 minutes' <= excluded.started_at then excluded.started_at
          else quota.started_at
        end,
        request_count = case
          when quota.started_at + interval '10 minutes' <= excluded.started_at then 1
          else quota.request_count + 1
        end
  where quota.started_at + interval '10 minutes' <= excluded.started_at or quota.request_count < request_limit
  returning true into is_allowed;

  return coalesce(is_allowed, false);
end;
$$;

create or replace function loadlight_private.consume_ai_quota()
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select loadlight_private.consume_ai_quota(false);
$$;

create or replace function public.consume_ai_quota(background_request boolean)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select loadlight_private.consume_ai_quota(background_request);
$$;

revoke execute on function loadlight_private.consume_ai_quota(boolean) from public, anon;
revoke execute on function public.consume_ai_quota(boolean) from public, anon;
grant execute on function loadlight_private.consume_ai_quota(boolean) to authenticated;
grant execute on function public.consume_ai_quota(boolean) to authenticated;

commit;
