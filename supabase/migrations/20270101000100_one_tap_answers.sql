-- ===========================================================================
-- One tap to the exact question: a lesson request (or a request to move a
-- lesson) can be answered from a signed link in the email. The app checks the
-- link's signature; only the server can call these functions.
--
-- A link belongs to one side of one lesson: 'tutor', 'family' (the account the
-- student is on) or 'guardian' (the parent of a student with their own account).
-- ===========================================================================

-- What the page shows: the open question for this side, if there is one, or how it ended. First names only.
create function public.lesson_question(p_session uuid, p_side text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with me as (select case when p_side = 'tutor' then 'tutor' else 'family' end as side),
  asked as (select * from public.sessions where id = p_session),
  -- A weekly request is answered as a whole, so it's shown from its first waiting week.
  weeks as (
    select x.* from public.sessions x, asked a
    where a.status = 'pending' and x.status = 'pending' and (x.id = a.id or (a.series_id is not null and x.series_id = a.series_id))
      and x.start_at > now()
  ),
  s as (
    select * from (select * from weeks union all select * from asked where not exists (select 1 from weeks)) u
    order by start_at limit 1
  )
  select jsonb_build_object(
    'id', s.id, 'status', case when s.status = 'pending' and least(s.start_at, coalesce(s.respond_by, s.start_at)) <= now() then 'expired' else s.status::text end,
    'question', case
      when s.status = 'pending' and s.proposed_by <> me.side and least(s.start_at, coalesce(s.respond_by, s.start_at)) > now() then 'lesson'
      when s.status = 'scheduled' and s.move_start_at is not null and s.move_proposed_by <> me.side
        and least(s.start_at, coalesce(s.move_respond_by, s.move_start_at)) > now() then 'move'
    end,
    'start_at', s.start_at, 'minutes', s.duration_minutes,
    'weeks', greatest((select count(*) from weeks), 1), 'until', (select max(start_at) from weeks),
    'move_start_at', s.move_start_at, 'move_minutes', s.move_minutes,
    'respond_by', case when s.status = 'pending' then s.respond_by else s.move_respond_by end,
    'note', case when s.status = 'pending' then s.request_note else s.move_note end,
    'subject', sub.name, 'student_name', st.first_name, 'tutor_name', private.short_name(tp.full_name),
    'self', fp.account_kind = 'student', 'student_id', s.student_id, 'tutor_id', s.tutor_id)
  from s cross join me
  join public.subjects sub on sub.id = s.subject_id
  join public.students st on st.id = s.student_id
  join public.profiles tp on tp.id = s.tutor_id
  join public.profiles fp on fp.id = s.family_id
  where p_side in ('tutor', 'family')
     or (p_side = 'guardian' and fp.account_kind = 'student'
         and exists (select 1 from public.guardians g where g.account_id = s.family_id and g.student_id = s.student_id))
$$;

-- Answers it. p_start and p_minutes are the time on the person's screen: if the
-- time has changed since, nothing happens and they see the new one first.
create function public.answer_lesson_by_link(
  p_session uuid, p_side text, p_question text, p_accept boolean, p_start timestamptz, p_minutes int
) returns text language plpgsql security definer set search_path = '' as $$
declare
  s public.sessions;
  q jsonb;
  v_actor uuid;
  v_claims text := current_setting('request.jwt.claims', true);
  v_result text;
  v_tprof public.profiles;
  v_payload jsonb;
begin
  if p_accept is null or p_start is null or p_minutes is null or p_question is null or p_question not in ('lesson', 'move')
     or p_side is null or p_side not in ('tutor', 'family', 'guardian') then
    raise exception 'Something was missing. Please try again.' using hint = 'BAD_INPUT';
  end if;
  select * into s from public.sessions where id = p_session for update;
  q := public.lesson_question(p_session, p_side);
  if s.id is null or q is null then raise exception 'Lesson not found.' using hint = 'NOT_FOUND'; end if;

  -- A second tap on the same answer isn't a mistake.
  if q ->> 'question' is null then
    if p_question = 'lesson' and s.status = (case when p_accept then 'scheduled' else 'declined' end)::public.session_status
       and s.start_at = p_start then
      return s.status::text;
    end if;
    if p_question = 'move' and s.status = 'scheduled' and s.move_start_at is null and p_accept = (s.start_at = p_start) then
      return case when p_accept then 'moved' else 'kept' end;
    end if;
    raise exception 'This was already answered, or it ran out of time.' using hint = 'NOT_PENDING';
  end if;
  if q ->> 'question' <> p_question
     or p_start is distinct from (case when p_question = 'move' then q ->> 'move_start_at' else q ->> 'start_at' end)::timestamptz
     or p_minutes is distinct from (case when p_question = 'move' then q ->> 'move_minutes' else q ->> 'minutes' end)::int then
    raise exception 'The time changed since you opened this. Please check the new time, then answer.' using hint = 'CHANGED';
  end if;

  -- Answer as the account, through the same functions the site uses, so every rule and email stays the same.
  v_actor := case when p_side = 'tutor' then s.tutor_id else s.family_id end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
  if p_question = 'lesson' then
    v_result := public.respond_session((q ->> 'id')::uuid, case when p_accept then 'accept' else 'decline' end, null, null,
      case when p_side = 'guardian' then case when p_accept then 'Confirmed by a parent' else 'Declined by a parent' end end)::text;
  else
    v_result := public.answer_move(s.id, p_accept);
  end if;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  -- The question is answered: stop asking in Updates.
  update public.updates set read_at = now()
  where user_id = v_actor and read_at is null and payload ->> 'session_id' in (p_session::text, q ->> 'id')
    and (kind in ('session_proposed', 'session_requested', 'session_countered', 'session_nudge') or (kind = 'session_moved' and payload ->> 'outcome' = 'requested'));

  -- Their parent answered, so the student hears about it.
  if p_side = 'guardian' then
    if v_result = 'scheduled' then
      -- "Booked" was filed as the student's own doing, already read.
      update public.updates set read_at = null
      where user_id = v_actor and kind = 'session_booked' and created_at = now() and payload ->> 'session_id' = q ->> 'id';
    else
      select * into v_tprof from public.profiles where id = s.tutor_id;
      v_payload := jsonb_build_object('session_id', q ->> 'id', 'subject', q ->> 'subject', 'student_name', q ->> 'student_name',
        'other_name', 'Your parent', 'weeks', (q ->> 'weeks')::int, 'when', private.fmt_when(p_start));
      if p_question = 'lesson' then
        perform private.add_update(v_actor, 'session_declined', v_payload || jsonb_build_object('reason', 'Lesson with ' || private.short_name(v_tprof.full_name)));
      else
        perform private.add_update(v_actor, 'session_moved', v_payload || jsonb_build_object(
          'outcome', case when p_accept then 'accepted' else 'declined' end, 'from', private.fmt_when(s.start_at)));
      end if;
    end if;
  end if;
  perform private.audit('lesson.answered_by_link', 'sessions', q ->> 'id',
    jsonb_build_object('side', p_side, 'question', p_question, 'accept', p_accept));
  return v_result;
end $$;

revoke execute on function public.lesson_question(uuid, text),
  public.answer_lesson_by_link(uuid, text, text, boolean, timestamptz, int) from public, anon, authenticated;
grant execute on function public.lesson_question(uuid, text),
  public.answer_lesson_by_link(uuid, text, text, boolean, timestamptz, int) to service_role;

-- "A new time was suggested" goes to either side: say which, so the email can carry that side's link.
select private.patch_function('public.respond_session(uuid,text,timestamp with time zone,integer,text)'::regprocedure,
$o$      'minutes', v_minutes, 'note', v_note, 'session_id', s.id),
      'session_countered:'$o$,
$n$      'minutes', v_minutes, 'note', v_note, 'session_id', s.id, 'role', case when v_side = 'tutor' then 'family' else 'tutor' end),
      'session_countered:'$n$);
