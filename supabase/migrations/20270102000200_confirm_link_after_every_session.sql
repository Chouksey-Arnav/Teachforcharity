-- ===========================================================================
-- Every session ends with the confirm link, not only the ones a tutor logs.
--
-- 20270102000100 emails the student (or parent) when the tutor logs a lesson.
-- If the tutor forgets, they'd never get it. Now, an hour after a session
-- ends with nothing logged and no answer, the same link goes out. An answer
-- given first is applied the moment the tutor logs it (log_session).
--
-- Sends more emails to real people. Apply after the site is deployed, right
-- after 20270102000100: the earlier page can't take an answer before the log.
-- ===========================================================================

-- One key each for "it ended" and "the tutor logged it": at most one of either, whatever runs twice.
create or replace function private.ask_to_confirm(p_session uuid, p_template text, p_practice text default null)
returns void language sql security definer set search_path = '' as $$
  select private.enqueue_email(fp.email, fp.full_name, p_template, jsonb_build_object(
      'recipient_first', private.first_name(fp.full_name), 'student_name', st.first_name,
      'self', fp.account_kind = 'student', 'other_name', private.short_name(tp.full_name), 'subject', sub.name,
      'when', private.fmt_when(s.start_at), 'practice', p_practice, 'session_id', s.id, 'logged', s.status = 'completed'),
    p_template || case when s.status = 'completed' then ':' else ':ended:' end || s.id)
  from public.sessions s
  join public.students st on st.id = s.student_id
  join public.subjects sub on sub.id = s.subject_id
  join public.profiles fp on fp.id = s.family_id
  join public.profiles tp on tp.id = s.tutor_id
  where s.id = p_session and s.family_attendance is null
    and (s.status = 'completed' or (s.status = 'scheduled' and s.end_at <= now()))
$$;

-- An hour gives the tutor time to log it, so most students get one email, not two.
-- Sessions that end in the evening are asked about after 7 AM Eastern. p_quiet: null = from the clock.
create function private.ask_after_lessons(p_quiet boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_hour int := extract(hour from now() at time zone 'America/New_York');
begin
  if coalesce(p_quiet, v_hour >= 21 or v_hour < 7) then return; end if;
  perform private.ask_to_confirm(s.id, 'session_confirm_request') from public.sessions s
  where s.status = 'scheduled' and s.family_attendance is null
    and s.end_at <= now() - interval '1 hour' and s.end_at > now() - interval '24 hours';
end $$;
revoke execute on function private.ask_after_lessons(boolean) from public, anon, authenticated;

select private.patch_function('private.run_maintenance()'::regprocedure,
$o$  perform private.run_student_consent_maintenance();$o$,
$n$  perform private.ask_after_lessons();
  perform private.run_student_consent_maintenance();$n$);

-- The tutor says it didn't take place: stop asking whether it did.
select private.patch_function('public.log_session(uuid,boolean,text,text,boolean)'::regprocedure,
$o$    perform private.log_event(s.id, 'scheduled', 'cancelled', s.start_at, coalesce(v_note, 'Did not take place'));
$o$,
$n$    perform private.log_event(s.id, 'scheduled', 'cancelled', s.start_at, coalesce(v_note, 'Did not take place'));
    perform private.read_update_group(s.family_id, 'confirm:' || s.id);
$n$);

-- What the link's page needs to know: is there still a question, and what was the answer?
create or replace function public.lesson_for_link(p_session uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id, 'status', s.status, 'start_at', s.start_at, 'minutes', s.duration_minutes,
    'subject', sub.name, 'student_name', st.first_name, 'tutor_name', private.short_name(tp.full_name),
    'practice_plan', s.practice_plan, 'answer', s.family_attendance,
    'waiting', s.family_attendance is null and s.status in ('scheduled', 'completed') and s.end_at <= now())
  from public.sessions s
  join public.subjects sub on sub.id = s.subject_id
  join public.students st on st.id = s.student_id
  join public.profiles tp on tp.id = s.tutor_id
  where s.id = p_session
$$;
