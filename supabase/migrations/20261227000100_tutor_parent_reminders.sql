-- Reminders while a tutor waits for their parent's OK.
--
-- Before: the parent got one email when the tutor finished signing up, then
-- nothing unless the tutor pressed "Send the email again".
-- Now: one day after the last email, then every other day, the parent gets a
-- fresh link and the tutor is told we sent it again and to ask them.
--
-- Tutor accounts aren't deleted while they wait (student accounts are, on day
-- 14), so the reminders stop by themselves after 7: about two weeks. A new
-- parent email starts the count again. Counting from the last email, not from
-- sign-up, means tutors already waiting are picked up too, and nobody is
-- emailed twice when the tutor has just resent it.

alter table public.tutor_profiles add column guardian_reminder_count int not null default 0;
comment on column public.tutor_profiles.guardian_reminder_count is
  'Automatic reminders sent to the current parent email (stops at 7). Separate from guardian_invite_count, which limits the tutor''s own resends.';

select private.patch_function('private.tutor_guardian_changed()'::regprocedure,
$o$    new.guardian_invite_count := 0;$o$,
$n$    new.guardian_invite_count := 0;
    new.guardian_reminder_count := 0;$n$);

create or replace function private.send_tutor_guardian_reminders(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare
  c_max constant int := 7;
  r record;
  v_token text;
  v_n int;
begin
  -- Daytime only, like the student reminders.
  if extract(hour from p_now at time zone 'America/New_York') not between 9 and 19 then return; end if;
  for r in
    select t.user_id, t.guardian_name, t.guardian_email, t.guardian_invite_count, t.guardian_reminder_count, t.grade, t.school,
           p.email, p.full_name
    from public.tutor_profiles t
    join public.profiles p on p.id = t.user_id
    -- Pending only: a parent who withdrew leaves the tutor paused, and isn't chased.
    where t.status = 'pending' and p.role = 'tutor' and p.onboarded_at is not null
      and t.guardian_approved_at is null and t.guardian_email is not null
      and t.guardian_reminder_count < c_max
      and coalesce(t.guardian_last_invited_at, p.onboarded_at)
          <= p_now - case when t.guardian_reminder_count = 0 then interval '1 day' else interval '2 days' end
    for update of t skip locked
  loop
    v_n := r.guardian_reminder_count + 1;
    v_token := private.issue_tutor_guardian_token(r.user_id);
    -- Issuing a link counts as an invite; put that back so reminders don't use up the tutor's own resends.
    update public.tutor_profiles set guardian_invite_count = r.guardian_invite_count, guardian_last_invited_at = p_now, guardian_reminder_count = v_n
    where user_id = r.user_id;
    perform private.enqueue_email(r.guardian_email, r.guardian_name, 'tutor_guardian_request', jsonb_build_object(
      'recipient_first', private.first_name(r.guardian_name), 'tutor_name', r.full_name, 'tutor_first', private.first_name(r.full_name),
      'grade', r.grade, 'school', r.school, 'token', v_token, 'reminder', true, 'reminders_left', c_max - v_n), null);
    perform private.enqueue_email(r.email, r.full_name, 'tutor_guardian_reminder', jsonb_build_object(
      'recipient_first', private.first_name(r.full_name), 'guardian_first', private.first_name(r.guardian_name),
      'guardian_email', r.guardian_email, 'reminders_left', c_max - v_n), null);
  end loop;
end $$;
revoke execute on function private.send_tutor_guardian_reminders(timestamptz) from public, anon, authenticated;

-- Runs with the rest of the 15-minute job.
select private.patch_function('private.run_maintenance()'::regprocedure,
$o$  perform private.run_student_consent_maintenance();$o$,
$n$  perform private.run_student_consent_maintenance();
  perform private.send_tutor_guardian_reminders();$n$);
