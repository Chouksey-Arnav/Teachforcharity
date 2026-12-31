-- Everyone hears about every change, and only ever agrees to what's on their screen.
--   1. A lesson moved back to a time it had before tells the tutor again. (The old key saw it as a repeat and sent nothing.)
--   2. Whoever moves a lesson, or says yes to a move, gets the new calendar invite too, like a booking does.
--   3. Accepting a move or a request checks the time the person was shown, in the same step.
--   4. A student's own parent hears about moves, cancellations and lessons stopping. Until now only bookings.
--   5. Cancellations carry the lesson's dates, so the email can take it off a calendar.
--   6. A moved lesson gets a reminder for its new time.
--   7. A tutor who is removed, and anyone whose account is erased, keeps no match. A match like that blocked the student
--      from getting a new tutor. Erasing an account also tells whoever was expecting a lesson.
-- No existing row is changed. It sends emails that weren't sent before (2, 4, 6, 7).
-- Run it before the new site is live: the new site sends the time with every yes. The old site works with it too.

-- One lesson's place on a calendar, in the shape 'session_booked' already uses.
create function private.lesson_date(p_id uuid, p_start timestamptz, p_end timestamptz) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('start_iso', p_start, 'end_iso', p_end, 'session_id', p_id)
$$;
revoke all on function private.lesson_date(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- Ends a tutor's or a family's matches when they've left for good, and tells the other side.
create function private.end_matches(p_user uuid, p_tell_family boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare
  t public.teacherships;
  v_tutor public.profiles;
  v_family public.profiles;
  v_first text;
  v_n int := 0;
begin
  for t in select * from public.teacherships where status = 'active' and (tutor_id = p_user or family_id = p_user) for update loop
    update public.teacherships set status = 'ended', ended_at = now(), ended_by = (select auth.uid()), end_reason = 'Left the program' where id = t.id;
    select * into v_tutor from public.profiles where id = t.tutor_id;
    select * into v_family from public.profiles where id = t.family_id;
    select first_name into v_first from public.students where id = t.student_id;
    if p_tell_family then
      perform private.enqueue_email(v_family.email, v_family.full_name, 'teachership_ended', jsonb_build_object(
        'recipient_first', private.first_name(v_family.full_name), 'role', 'family', 'by', 'program', 'other_name', private.short_name(v_tutor.full_name),
        'student_name', v_first), 'teachership_ended:family:' || t.id);
      perform private.guardian_fyi(t.student_id, 'teachership_ended', jsonb_build_object(
        'role', 'family', 'by', 'program', 'other_name', private.short_name(v_tutor.full_name), 'student_name', v_first), 'teachership_ended:family:' || t.id);
    else
      perform private.enqueue_email(v_tutor.email, v_tutor.full_name, 'teachership_ended', jsonb_build_object(
        'recipient_first', private.first_name(v_tutor.full_name), 'role', 'tutor', 'by', 'program', 'other_name', v_first,
        'student_name', v_first), 'teachership_ended:tutor:' || t.id);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function private.end_matches(uuid, boolean) from public, anon, authenticated;

-- ===== Moves =====
select private.patch_function('public.move_lesson(uuid,timestamptz,int,text)'::regprocedure,
  $o$  v_end timestamptz;
begin$o$,
  $n$  v_end timestamptz;
  v_mover public.profiles;
  v_moved jsonb;
  v_key text;
begin$n$);
select private.patch_function('public.move_lesson(uuid,timestamptz,int,text)'::regprocedure,
  $o$    perform private.apply_move(s, p_start, v_minutes, v_uid, v_note);$o$,
  $n$    perform private.apply_move(s, p_start, v_minutes, v_uid, v_note);
    -- One key per move, not per time: a lesson can move back to where it was.
    select count(*) || ':' || extract(epoch from p_start)::bigint into v_key
      from public.session_events where session_id = s.id and note like 'Moved from%';
    select * into v_mover from public.profiles where id = s.family_id;
    v_moved := jsonb_build_object('outcome', 'moved', 'other_name', private.short_name(v_tprof.full_name),
      'student_name', v_student.first_name, 'subject', v_subject.name, 'from', private.fmt_when(s.start_at), 'when', private.fmt_when(p_start),
      'minutes', v_minutes, 'start_iso', p_start, 'end_iso', v_end, 'session_id', s.id);$n$);
select private.patch_function('public.move_lesson(uuid,timestamptz,int,text)'::regprocedure,
  $o$      'session_moved:' || s.id || ':' || extract(epoch from p_start)::bigint);
    return 'moved';$o$,
  $n$      'session_moved:' || s.id || ':' || v_key);
    -- The mover's calendar has the old time too, and so does the student's own parent's.
    perform private.enqueue_email(v_mover.email, v_mover.full_name, 'session_moved', v_moved || jsonb_build_object(
      'recipient_first', private.first_name(v_mover.full_name), 'role', 'family'), 'session_moved:' || s.id || ':' || v_key || ':self');
    perform private.guardian_fyi(s.student_id, 'session_moved', v_moved, 'session_moved:' || s.id || ':' || v_key);
    return 'moved';$n$);

-- Two new optional inputs: the time and length on the person's screen.
drop function public.answer_move(uuid, boolean);
create function public.answer_move(p_session uuid, p_accept boolean, p_start timestamptz default null, p_minutes int default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  s public.sessions;
  v_side text;
  v_tutor public.tutor_profiles;
  v_tprof public.profiles;
  v_fprof public.profiles;
  v_asker public.profiles;
  v_student public.students;
  v_subject public.subjects;
  v_moved jsonb;
begin
  select * into s from public.sessions where id = p_session for update;
  if not found then raise exception 'Lesson not found.' using hint = 'NOT_FOUND'; end if;
  if v_uid = s.tutor_id then v_side := 'tutor';
  elsif v_uid = s.family_id then v_side := 'family';
  else raise exception 'Lesson not found.' using hint = 'NOT_FOUND';
  end if;
  if s.status <> 'scheduled' or s.move_start_at is null then
    raise exception 'There''s no request to move this lesson any more.' using hint = 'NOT_PENDING';
  end if;
  -- Nobody agrees to a time they haven't seen.
  if p_accept and (p_start <> s.move_start_at or p_minutes <> s.move_minutes) then
    raise exception 'The time changed since you opened this. Please check the new time, then answer.' using hint = 'CHANGED';
  end if;
  select * into v_tprof from public.profiles where id = s.tutor_id;
  select * into v_fprof from public.profiles where id = s.family_id;
  select * into v_student from public.students where id = s.student_id;
  select * into v_subject from public.subjects where id = s.subject_id;
  v_asker := case when s.move_proposed_by = 'tutor' then v_tprof else v_fprof end;

  -- The person who asked can take it back.
  if s.move_proposed_by = v_side then
    if p_accept then raise exception 'Waiting for the other side to answer.' using hint = 'NOT_YOUR_TURN'; end if;
    update public.sessions set move_start_at = null, move_minutes = null, move_proposed_by = null, move_note = null where id = s.id;
    perform private.log_event(s.id, 'scheduled', 'scheduled', s.start_at, 'Request to move taken back');
    return 'kept';
  end if;

  if not p_accept then
    update public.sessions set move_start_at = null, move_minutes = null, move_proposed_by = null, move_note = null where id = s.id;
    perform private.log_event(s.id, 'scheduled', 'scheduled', s.start_at, 'Request to move declined');
    perform private.enqueue_email(v_asker.email, v_asker.full_name, 'session_moved', jsonb_build_object(
      'recipient_first', private.first_name(v_asker.full_name), 'outcome', 'declined', 'role', s.move_proposed_by,
      'other_name', case when v_side = 'tutor' then private.short_name(v_tprof.full_name) else v_student.first_name end,
      'student_name', v_student.first_name, 'subject', v_subject.name,
      'from', private.fmt_when(s.start_at), 'when', private.fmt_when(s.move_start_at), 'session_id', s.id),
      'session_moved:declined:' || s.id || ':' || s.move_round);
    return 'kept';
  end if;

  if coalesce(s.move_respond_by, s.move_start_at) <= now() or s.move_start_at < now() + interval '2 hours' then
    raise exception 'That new time is too close now. Suggest a different one.' using hint = 'EXPIRED';
  end if;
  select * into v_tutor from public.tutor_profiles where user_id = s.tutor_id for update;
  if v_tutor.status <> 'active' then raise exception 'This tutor isn''t available right now.' using hint = 'TUTOR_UNAVAILABLE'; end if;
  if not private.has_consent(s.student_id) then
    raise exception 'Parent consent for this student isn''t active.' using hint = 'CONSENT_REQUIRED';
  end if;
  perform private.validate_slot(s.move_start_at, s.move_minutes);
  perform private.apply_move(s, s.move_start_at, s.move_minutes, v_uid, null);
  v_moved := jsonb_build_object('student_name', v_student.first_name, 'subject', v_subject.name,
    'from', private.fmt_when(s.start_at), 'when', private.fmt_when(s.move_start_at), 'minutes', s.move_minutes,
    'start_iso', s.move_start_at, 'end_iso', s.move_start_at + make_interval(mins => s.move_minutes), 'session_id', s.id);
  perform private.enqueue_email(v_asker.email, v_asker.full_name, 'session_moved', v_moved || jsonb_build_object(
    'recipient_first', private.first_name(v_asker.full_name), 'outcome', 'accepted', 'role', s.move_proposed_by,
    'other_name', case when v_side = 'tutor' then private.short_name(v_tprof.full_name) else v_student.first_name end),
    'session_moved:accepted:' || s.id || ':' || s.move_round);
  -- Whoever said yes needs the new invite as well, and so does the student's own parent.
  if v_side = 'tutor' then
    perform private.enqueue_email(v_tprof.email, v_tprof.full_name, 'session_moved', v_moved || jsonb_build_object(
      'recipient_first', private.first_name(v_tprof.full_name), 'outcome', 'moved', 'role', 'tutor', 'other_name', v_student.first_name),
      'session_moved:accepted:' || s.id || ':' || s.move_round || ':self');
  else
    perform private.enqueue_email(v_fprof.email, v_fprof.full_name, 'session_moved', v_moved || jsonb_build_object(
      'recipient_first', private.first_name(v_fprof.full_name), 'outcome', 'moved', 'role', 'family', 'other_name', private.short_name(v_tprof.full_name)),
      'session_moved:accepted:' || s.id || ':' || s.move_round || ':self');
  end if;
  perform private.guardian_fyi(s.student_id, 'session_moved', v_moved || jsonb_build_object(
    'outcome', 'moved', 'other_name', private.short_name(v_tprof.full_name)), 'session_moved:accepted:' || s.id || ':' || s.move_round);
  return 'moved';
end $$;
revoke all on function public.answer_move(uuid, boolean, timestamptz, int) from public, anon;
grant execute on function public.answer_move(uuid, boolean, timestamptz, int) to authenticated, service_role;

-- When a parent answers from their link, the student hears it once: from "Your parent", unread.
select private.patch_function('public.answer_lesson_by_link(uuid,text,text,boolean,timestamptz,int)'::regprocedure,
  $o$        perform private.add_update(v_actor, 'session_moved', v_payload$o$,
  $n$        delete from public.updates where user_id = v_actor and kind = 'session_moved' and created_at = now()
          and payload ->> 'session_id' = s.id::text and payload ->> 'outcome' = 'moved';
        perform private.add_update(v_actor, 'session_moved', v_payload$n$);

-- ===== Accepting a request =====
select private.patch_function('public.respond_session(uuid,text,timestamptz,int,text)'::regprocedure,
  $o$  if p_action = 'accept' then
$o$,
  $n$  if p_action = 'accept' then
    -- Nobody agrees to a time they haven't seen.
    if p_start <> s.start_at or p_minutes <> s.duration_minutes then
      raise exception 'The time changed since you opened this. Please check the new time, then answer.' using hint = 'CHANGED';
    end if;
$n$);

-- ===== Cancellations =====
select private.patch_function('public.cancel_session(uuid,text,text)'::regprocedure,
  $o$  v_late boolean := false;
begin$o$,
  $n$  v_late boolean := false;
  v_dates jsonb := '[]';
begin$n$);
select private.patch_function('public.cancel_session(uuid,text,text)'::regprocedure,
  $o$    v_n := v_n + 1;$o$,
  $n$    if r.status = 'scheduled' then v_dates := v_dates || private.lesson_date(r.id, r.start_at, r.end_at); end if;
    v_n := v_n + 1;$n$);
select private.patch_function('public.cancel_session(uuid,text,text)'::regprocedure,
  $o$    'count', v_n, 'reason', v_reason, 'session_id', s.id), 'session_cancelled:' || s.id);$o$,
  $n$    'count', v_n, 'reason', v_reason, 'session_id', s.id, 'dates', v_dates), 'session_cancelled:' || s.id);
  if v_dates <> '[]' then
    perform private.guardian_fyi(s.student_id, 'session_cancelled', jsonb_build_object(
      'other_name', case when v_side = 'tutor' then private.short_name(v_tprof.full_name) else v_student.first_name end,
      'student_name', v_student.first_name, 'subject', v_subject.name, 'when', private.fmt_when(s.start_at),
      'count', v_n, 'reason', v_reason, 'session_id', s.id, 'dates', v_dates), 'session_cancelled:' || s.id);
  end if;$n$);

select private.patch_function('private.cancel_tutor_upcoming(uuid,text)'::regprocedure,
  $o$      'session_id', r.id), 'session_cancelled:' || r.id);$o$,
  $n$      'session_id', r.id, 'dates', case when r.status = 'scheduled' then jsonb_build_array(private.lesson_date(r.id, r.start_at, r.end_at)) end),
      'session_cancelled:' || r.id);
    if r.status = 'scheduled' then
      perform private.guardian_fyi(r.student_id, 'session_cancelled', jsonb_build_object(
        'other_name', private.short_name(r.tutor_full), 'student_name', r.student_first, 'subject', r.subject_name,
        'when', private.fmt_when(r.start_at), 'reason', p_reason, 'session_id', r.id,
        'dates', jsonb_build_array(private.lesson_date(r.id, r.start_at, r.end_at))), 'session_cancelled:' || r.id);
    end if;$n$);

select private.patch_function('private.revoke_student_consent(uuid,text)'::regprocedure,
  $o$'session_id', r.id), 'session_cancelled:' || r.id);$o$,
  $n$'session_id', r.id,
      'dates', case when r.status = 'scheduled' then jsonb_build_array(private.lesson_date(r.id, r.start_at, r.end_at)) end), 'session_cancelled:' || r.id);$n$);

-- ===== Lessons together stop =====
select private.patch_function('public.set_teachership(uuid,text,text)'::regprocedure,
  $o$  v_n int := 0;
begin$o$,
  $n$  v_n int := 0;
  v_dates jsonb := '[]';
begin$n$);
select private.patch_function('public.set_teachership(uuid,text,text)'::regprocedure,
  $o$    v_n := v_n + 1;$o$,
  $n$    if r.status = 'scheduled' then v_dates := v_dates || private.lesson_date(r.id, r.start_at, r.end_at); end if;
    v_n := v_n + 1;$n$);
select private.patch_function('public.set_teachership(uuid,text,text)'::regprocedure,
  $o$    'student_name', v_student.first_name, 'cancelled', v_n, 'reason', v_reason), 'teachership_ended:' || t.id);$o$,
  $n$    'student_name', v_student.first_name, 'cancelled', v_n, 'reason', v_reason, 'dates', v_dates), 'teachership_ended:' || t.id);
  perform private.guardian_fyi(t.student_id, 'teachership_ended', jsonb_build_object(
    'role', 'family', 'by_student', v_side = 'family', 'other_name', private.short_name(v_tprof.full_name),
    'student_name', v_student.first_name, 'cancelled', v_n, 'reason', v_reason, 'dates', v_dates), 'teachership_ended:' || t.id);$n$);

select private.patch_function('public.admin_unmatch(uuid,text)'::regprocedure,
  $o$  v_n int := 0;
begin$o$,
  $n$  v_n int := 0;
  v_dates jsonb := '[]';
begin$n$);
select private.patch_function('public.admin_unmatch(uuid,text)'::regprocedure,
  $o$    v_n := v_n + 1;$o$,
  $n$    if r.status = 'scheduled' then v_dates := v_dates || private.lesson_date(r.id, r.start_at, r.end_at); end if;
    v_n := v_n + 1;$n$);
select private.patch_function('public.admin_unmatch(uuid,text)'::regprocedure,
  $o$'cancelled', v_n), 'teachership_ended:$o$,
  $n$'cancelled', v_n, 'dates', v_dates), 'teachership_ended:$n$);
select private.patch_function('public.admin_unmatch(uuid,text)'::regprocedure,
  $o$  perform private.audit('match.ended'$o$,
  $n$  perform private.guardian_fyi(t.student_id, 'teachership_ended', jsonb_build_object(
    'role', 'family', 'by', 'program', 'other_name', private.short_name(v_tutor.full_name),
    'student_name', v_student.first_name, 'cancelled', v_n, 'dates', v_dates), 'teachership_ended:family:' || t.id);
  perform private.audit('match.ended'$n$);

-- ===== Reminders =====
-- The key now has the start time in it. A reminder sent under the old key for the time a lesson is still at counts too.
select private.patch_function('private.run_maintenance()'::regprocedure,
  $o$'session_reminder:tutor:' || r.id);$o$, $n$'session_reminder:tutor:' || r.id || ':' || extract(epoch from r.start_at)::bigint);$n$);
select private.patch_function('private.run_maintenance()'::regprocedure,
  $o$'session_reminder:family:' || r.id);$o$, $n$'session_reminder:family:' || r.id || ':' || extract(epoch from r.start_at)::bigint);$n$);
select private.patch_function('private.run_maintenance()'::regprocedure,
  $o$      and s.updated_at <= s.start_at - interval '24 hours'$o$,
  $n$      and s.updated_at <= s.start_at - interval '24 hours'
      and not exists (select 1 from public.email_outbox o where o.dedupe_key = 'session_reminder:tutor:' || s.id
                      and o.created_at > s.start_at - interval '24 hours')$n$);

-- ===== People who leave =====
select private.patch_function('public.admin_set_tutor_status(uuid,public.tutor_status,text)'::regprocedure,
  $o$    v_cancelled := private.cancel_tutor_upcoming(p_tutor, 'The tutor is temporarily unavailable.');
  end if;$o$,
  $n$    v_cancelled := private.cancel_tutor_upcoming(p_tutor, case when p_status = 'removed' then 'The tutor is no longer available.' else 'The tutor is temporarily unavailable.' end);
  end if;
  if p_status = 'removed' then perform private.end_matches(p_tutor, true); end if;$n$);

select private.patch_function('private.erase_account(uuid,text,text)'::regprocedure,
  $o$  if not v_has_history then
    delete$o$,
  $n$  -- While both sides still have a name and an email: call off what's booked and tell the other side.
  if p.role = 'tutor' then
    perform private.cancel_tutor_upcoming(p_user, 'The tutor is no longer available.');
  else
    perform private.revoke_student_consent(x.student_id, p_by) from (
      select distinct student_id from public.sessions where family_id = p_user and status in ('pending', 'scheduled') and start_at > now()) x;
  end if;
  perform private.end_matches(p_user, p.role = 'tutor');
  if not v_has_history then
    delete$n$);
select private.patch_function('private.erase_account(uuid,text,text)'::regprocedure,
  $o$    perform private.cancel_tutor_upcoming(p_user, 'The tutor is no longer available.');
  end if;
  update$o$,
  $n$  end if;
  update$n$);
