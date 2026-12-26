-- Reminders while a student account waits for a parent's OK.
--
-- Before: the parent got up to 3 reminders, 3 days apart, and the student none.
-- Now: from one day after sign-up, then every other day until someone answers or
-- the account is deleted on day 14 (days 1, 3, 5, 7, 9, 11, 13), the parent gets a
-- fresh link and the student is told we sent it again and to ask them.
--
-- The de-duplication key makes each day's emails go out once however often the
-- job runs. Reminders don't touch invite_count, which limits the student's own
-- "Send it again" button.

create or replace function private.send_consent_reminders(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_token text;
  v_resent boolean;
begin
  -- Daytime only. Every reminder day is 24 hours long, so it always includes a daytime.
  if extract(hour from p_now at time zone 'America/New_York') not between 9 and 19 then return; end if;
  for r in
    select p.id, p.email, p.full_name, s.first_name as student_first, x.day,
           g.id as guardian_id, g.name as guardian_name, g.email as guardian_email, g.last_invited_at
    from public.profiles p
    cross join lateral (select floor(extract(epoch from p_now - p.created_at) / 86400)::int as day) x
    left join lateral (select * from public.students where family_id = p.id order by created_at limit 1) s on true
    left join public.guardians g on g.student_id = s.id
    where p.account_kind = 'student'
      and x.day between 1 and 13 and x.day % 2 = 1
      -- Any answer ends it, including a parent who approved and later withdrew.
      and not exists (select 1 from public.consents c join public.students cs on cs.id = c.student_id where cs.family_id = p.id)
      and not exists (select 1 from public.email_outbox o where o.dedupe_key = 'student_consent_reminder:' || p.id || ':' || x.day)
    for update of p skip locked
  loop
    -- Skip the parent if the student has just sent it to them.
    v_resent := r.guardian_id is not null and r.last_invited_at < p_now - interval '12 hours';
    if v_resent then
      v_token := private.issue_guardian_token(r.guardian_id, 30);
      update public.guardians set last_invited_at = p_now where id = r.guardian_id;
      perform private.enqueue_email(r.guardian_email, r.guardian_name, 'guardian_invite', jsonb_build_object(
        'recipient_first', private.first_name(r.guardian_name), 'student_name', r.student_first, 'token', v_token,
        'reminder', true, 'days_left', 14 - r.day), 'guardian_reminder:' || r.id || ':' || r.day);
    end if;
    perform private.enqueue_email(r.email, r.full_name, 'student_consent_reminder', jsonb_build_object(
      'recipient_first', private.first_name(r.full_name), 'guardian_first', private.first_name(r.guardian_name),
      'guardian_email', r.guardian_email, 'resent', v_resent, 'days_left', 14 - r.day),
      'student_consent_reminder:' || r.id || ':' || r.day);
  end loop;
end $$;

create or replace function private.run_student_consent_maintenance()
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  perform private.send_consent_reminders();

  -- Student accounts that no parent approved within 14 days are deleted (COPPA:
  -- data collected to seek consent is not kept when consent never comes).
  for r in
    select p.id, p.email, p.full_name from public.profiles p
    where p.account_kind = 'student' and p.created_at < now() - interval '14 days'
      and not exists (select 1 from public.consents c join public.students s on s.id = c.student_id where s.family_id = p.id)
    limit 200
  loop
    perform private.enqueue_email(r.email, r.full_name, 'student_account_expired',
      jsonb_build_object('recipient_first', private.first_name(r.full_name)), 'student_account_expired:' || r.id);
    insert into public.audit_log (action, target_type, target_id, data)
    values ('account.expired_without_consent', 'profile', r.id::text, jsonb_build_object('email', r.email));
    delete from auth.users where id = r.id;
  end loop;
end $$;

revoke execute on function private.send_consent_reminders(timestamptz), private.run_student_consent_maintenance() from public, anon, authenticated;
