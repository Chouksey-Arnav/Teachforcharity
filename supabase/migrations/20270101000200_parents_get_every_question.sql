-- ===========================================================================
-- The parent of a student with their own account gets every question the
-- student gets, with the same buttons: a new time suggested, a request to move
-- a lesson, the reminder, and a tutor asking to teach. (They already get the
-- email when a tutor proposes a lesson.) The first answer counts.
--
-- Apply after the site is deployed: the earlier templates would show parents
-- a button to a page they can't open.
-- ===========================================================================
select private.patch_function('public.respond_session(uuid,text,timestamp with time zone,integer,text)'::regprocedure,
$o$      'session_countered:' || s.id || ':' || (s.proposal_round + 1));$o$,
$n$      'session_countered:' || s.id || ':' || (s.proposal_round + 1));
    if v_side = 'tutor' then
      perform private.guardian_fyi(s.student_id, 'session_countered', jsonb_build_object(
        'other_name', private.short_name(v_tprof.full_name), 'student_name', v_student.first_name, 'subject', v_subject.name,
        'when', private.fmt_when(p_start), 'weeks', v_n, 'weekly', case when v_n > 1 then private.fmt_weekly(p_start) end,
        'minutes', v_minutes, 'note', v_note, 'session_id', s.id),
        'session_countered:' || s.id || ':' || (s.proposal_round + 1));
    end if;$n$);

select private.patch_function('public.move_lesson(uuid,timestamp with time zone,integer,text)'::regprocedure,
$o$    'session_moved:ask:' || s.id || ':' || (s.move_round + 1));$o$,
$n$    'session_moved:ask:' || s.id || ':' || (s.move_round + 1));
  if v_side = 'tutor' then
    perform private.guardian_fyi(s.student_id, 'session_moved', jsonb_build_object(
      'outcome', 'requested', 'other_name', private.short_name(v_tprof.full_name), 'student_name', v_student.first_name,
      'subject', v_subject.name, 'from', private.fmt_when(s.start_at), 'when', private.fmt_when(p_start), 'minutes', v_minutes, 'note', v_note,
      'respond_by', (select private.fmt_when(move_respond_by) from public.sessions where id = s.id), 'session_id', s.id),
      'session_moved:ask:' || s.id || ':' || (s.move_round + 1));
  end if;$n$);

select private.patch_function('private.notify_nudge(public.sessions,boolean)'::regprocedure,
$o$    'session_nudge:' || s.id || ':' || case when p_move then 'm' || s.move_round else 'r' || s.proposal_round end);$o$,
$n$    'session_nudge:' || s.id || ':' || case when p_move then 'm' || s.move_round else 'r' || s.proposal_round end);
  if v_turn = 'family' then
    perform private.guardian_fyi(s.student_id, 'session_nudge', jsonb_build_object(
      'move', p_move, 'other_name', private.short_name(v_tprof.full_name), 'student_name', v_student.first_name, 'subject', v_subject.name,
      'when', private.fmt_when(case when p_move then s.move_start_at else s.start_at end),
      'from', case when p_move then private.fmt_when(s.start_at) end,
      'respond_by', private.fmt_when(case when p_move then s.move_respond_by else s.respond_by end), 'session_id', s.id),
      'session_nudge:' || s.id || ':' || case when p_move then 'm' || s.move_round else 'r' || s.proposal_round end);
  end if;$n$);

select private.patch_function('public.tutor_request(uuid,uuid,text)'::regprocedure,
$o$private.guardian_fyi(p_student, 'tutor_request', v_payload, $o$,
$n$private.guardian_fyi(p_student, 'tutor_request', v_payload || jsonb_build_object('request_id', v_id), $n$);
