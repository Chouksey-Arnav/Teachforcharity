-- Push the student or tutor, not the parent, while an account waits for a parent's OK.
--
-- Before: the student or tutor heard from us only when their parent was reminded,
-- from day 1, every other day.
-- Now: they're reminded to go and ask 1 hour and 5 hours after the parent was
-- emailed, daily on days 1 to 7, then days 9, 11 and 13. The parent's reminders
-- keep their schedule: every one replaces the approval link, so more of them would
-- leave dead links in the inbox.

-- One row per waiting account. A different parent email starts the schedule again.
create table private.approval_nudges (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  guardian_email text,
  started_at timestamptz not null,
  last_slot int not null default 0,
  last_sent_at timestamptz
);
comment on table private.approval_nudges is 'Where each student or tutor waiting for a parent is in the reminder schedule (private.nudge_slot).';
revoke all on private.approval_nudges from public, anon, authenticated;

-- How many of the 12 reminder times have passed.
create function private.nudge_slot(p_elapsed interval)
returns int language sql immutable set search_path = '' as $$
  select count(*)::int from unnest(array[1, 5, 24, 48, 72, 96, 120, 144, 168, 216, 264, 312]) h
  where extract(epoch from p_elapsed) >= h * 3600
$$;

create function private.send_approval_nudges(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare
  c_last constant int := 12;
  r record;
  n private.approval_nudges;
  v_slot int;
  v_resent boolean;
begin
  -- 9 AM to 9 PM Eastern. Students sign up after school, so an hour later is often the evening.
  if extract(hour from p_now at time zone 'America/New_York') not between 9 and 20 then return; end if;
  for r in
    select p.id, p.email, p.full_name, 'student_consent_reminder' as template, p.created_at,
           g.name as guardian_name, g.email as guardian_email, g.last_invited_at as invited_at
    from public.profiles p
    left join lateral (select g.* from public.guardians g join public.students s on s.id = g.student_id where s.family_id = p.id order by s.created_at limit 1) g on true
    where p.account_kind = 'student' and p.created_at > p_now - interval '14 days'
      -- Any answer ends it, including a parent who approved and later withdrew.
      and not exists (select 1 from public.consents c join public.students cs on cs.id = c.student_id where cs.family_id = p.id)
    union all
    select p.id, p.email, p.full_name, 'tutor_guardian_reminder', p.onboarded_at,
           t.guardian_name, t.guardian_email, t.guardian_last_invited_at
    from public.tutor_profiles t
    join public.profiles p on p.id = t.user_id
    where t.status = 'pending' and p.role = 'tutor' and p.onboarded_at is not null
      and t.guardian_approved_at is null and t.guardian_email is not null
  loop
    insert into private.approval_nudges as x (user_id, guardian_email, started_at)
    values (r.id, r.guardian_email, coalesce(r.invited_at, r.created_at))
    on conflict (user_id) do update set guardian_email = excluded.guardian_email, started_at = excluded.started_at, last_slot = 0
      where x.guardian_email is distinct from excluded.guardian_email;
    -- Locked, so two runs at once can't both send.
    select * into n from private.approval_nudges where user_id = r.id for update skip locked;
    continue when not found;

    v_slot := private.nudge_slot(p_now - n.started_at);
    -- Reminders missed overnight are skipped: only the latest one due is sent.
    continue when v_slot <= n.last_slot or p_now - n.started_at >= interval '14 days'
      or n.last_sent_at > p_now - interval '3 hours'
      -- The parent was emailed within the hour: give them a chance to answer first.
      or r.invited_at > p_now - interval '1 hour';

    v_resent := coalesce(r.invited_at > greatest(n.started_at, n.last_sent_at), false);
    update private.approval_nudges set last_slot = v_slot, last_sent_at = p_now where user_id = r.id;
    perform private.enqueue_email(r.email, r.full_name, r.template, jsonb_build_object(
      'recipient_first', private.first_name(r.full_name), 'guardian_first', private.first_name(r.guardian_name),
      'guardian_email', r.guardian_email, 'resent', v_resent)
      || case when r.template = 'student_consent_reminder'
              then jsonb_build_object('days_left', greatest(1, 14 - floor(extract(epoch from p_now - r.created_at) / 86400)::int))
              else jsonb_build_object('reminders_left', c_last - v_slot) end,
      'approval_nudge:' || r.id || ':' || extract(epoch from n.started_at)::bigint || ':' || v_slot);
  end loop;
end $$;
revoke execute on function private.nudge_slot(interval), private.send_approval_nudges(timestamptz) from public, anon, authenticated;

-- The parent's reminders: same days as before, now without the copy to the student.
create or replace function private.send_consent_reminders(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_token text;
begin
  -- Daytime only. Every reminder day is 24 hours long, so it always includes a daytime.
  if extract(hour from p_now at time zone 'America/New_York') not between 9 and 19 then return; end if;
  for r in
    select p.id, s.first_name as student_first, x.day, g.id as guardian_id, g.name as guardian_name, g.email as guardian_email
    from public.profiles p
    cross join lateral (select floor(extract(epoch from p_now - p.created_at) / 86400)::int as day) x
    join lateral (select * from public.students where family_id = p.id order by created_at limit 1) s on true
    join public.guardians g on g.student_id = s.id
    where p.account_kind = 'student'
      and x.day between 1 and 13 and x.day % 2 = 1
      -- Any answer ends it, including a parent who approved and later withdrew.
      and not exists (select 1 from public.consents c join public.students cs on cs.id = c.student_id where cs.family_id = p.id)
      and not exists (select 1 from public.email_outbox o where o.dedupe_key = 'guardian_reminder:' || p.id || ':' || x.day)
      -- Not if they were emailed in the last 12 hours, for example because the student has just sent it again.
      and g.last_invited_at < p_now - interval '12 hours'
    for update of p skip locked
  loop
    v_token := private.issue_guardian_token(r.guardian_id, 30);
    update public.guardians set last_invited_at = p_now where id = r.guardian_id;
    perform private.enqueue_email(r.guardian_email, r.guardian_name, 'guardian_invite', jsonb_build_object(
      'recipient_first', private.first_name(r.guardian_name), 'student_name', r.student_first, 'token', v_token,
      'reminder', true, 'days_left', 14 - r.day), 'guardian_reminder:' || r.id || ':' || r.day);
  end loop;
end $$;

select private.patch_function('private.send_tutor_guardian_reminders(timestamptz)'::regprocedure,
$o$    perform private.enqueue_email(r.email, r.full_name, 'tutor_guardian_reminder', jsonb_build_object(
      'recipient_first', private.first_name(r.full_name), 'guardian_first', private.first_name(r.guardian_name),
      'guardian_email', r.guardian_email, 'reminders_left', c_max - v_n), null);
$o$, '');

-- Runs with the rest of the 15-minute job, after the parents' reminders.
select private.patch_function('private.run_maintenance()'::regprocedure,
$o$  perform private.send_tutor_guardian_reminders();$o$,
$n$  perform private.send_tutor_guardian_reminders();
  perform private.send_approval_nudges();$n$);
