-- 1. Same instrument, or no match.
-- 2. A two-minute sign-up: only what's needed to match is required.
-- 3. Two booking fixes (cancelling an expired request, accepting while the tutor's settings change).
-- 4. Plain-English descriptions on every table.
-- 5. `overview`: five easy-to-read, name-free views of the whole program for the Supabase Table Editor,
--    and admin_program_board() for the admin console.
-- Additive: the previous version of the site keeps working while this is applied first.

-- ===========================================================================
-- 1. Same instrument, or no match
-- ===========================================================================

-- Used by booking, proposing, offering, both waitlists and the admin overview.
-- Before, a clarinet tutor also counted as able to teach saxophone.
create or replace function private.tutor_can_teach(p_tutor uuid, p_subject uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.tutor_subjects where tutor_id = p_tutor and subject_id = p_subject)
$$;

-- `related` stays in the answer (always 0) so an older copy of the site keeps working.
create or replace function public.public_instrument_supply()
returns jsonb language sql stable security definer set search_path to '' as $$
  with live as (
    select ts.tutor_id, ts.subject_id
    from public.tutor_subjects ts
    join public.tutor_profiles tp on tp.user_id = ts.tutor_id
    where tp.status = 'active' and tp.accepting_students
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'slug', s.slug, 'name', s.name, 'family', s.family,
      'open', (select count(distinct l.tutor_id) from live l where l.subject_id = s.id),
      'related', 0)
    order by s.name), '[]'::jsonb)
  from public.subjects s
  where s.is_active and not s.is_custom
$$;

-- ===========================================================================
-- 2. A two-minute sign-up
-- ===========================================================================

-- The short sign-up doesn't ask how long a student has played. Unknown is stored as unknown, not as "0 years".
alter table public.student_subjects alter column years_playing drop not null;

-- ===========================================================================
-- 3. Booking (and the two messages that mentioned related instruments)
-- ===========================================================================

create or replace function public.tutor_offer(p_student uuid, p_subject uuid, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  t public.tutor_profiles;
  v_me public.profiles;
  v_student public.students;
  v_account public.profiles;
  v_subject public.subjects;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_thread uuid;
begin
  select * into t from public.tutor_profiles where user_id = v_uid for update;
  if not found or t.status <> 'active' then
    raise exception 'Only active tutors can offer lessons.' using hint = 'FORBIDDEN';
  end if;
  if not t.accepting_students then
    raise exception 'Turn on “Accepting new students” first.' using hint = 'TUTOR_NOT_ACCEPTING';
  end if;
  if private.active_student_count(v_uid) >= t.max_students then
    raise exception 'You''re at your student limit. Raise it on your profile to offer more lessons.' using hint = 'TUTOR_FULL';
  end if;
  select * into v_student from public.students where id = p_student and is_active;
  if not found or not private.has_consent(p_student) then raise exception 'Student not found.' using hint = 'NOT_FOUND'; end if;
  if not exists (select 1 from public.student_subjects where student_id = p_student and subject_id = p_subject) then
    raise exception 'That student isn''t looking for help with that instrument.' using hint = 'SUBJECT_MISMATCH';
  end if;
  if not private.tutor_can_teach(v_uid, p_subject) then
    raise exception 'You can only teach instruments on your profile. Add this one there first.' using hint = 'SUBJECT_MISMATCH';
  end if;
  if v_note is not null and private.message_violation(v_note, 'tutor') is not null then
    raise exception 'Your note can''t include %.', private.message_violation(v_note, 'tutor') using hint = 'MESSAGE_BLOCKED';
  end if;
  if exists (select 1 from public.tutor_offers where tutor_id = v_uid and student_id = p_student and created_at > now() - interval '14 days') then
    raise exception 'You already offered to teach this student recently. Give them time to reply.' using hint = 'DUPLICATE';
  end if;
  if (select count(*) from public.tutor_offers where tutor_id = v_uid and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You can send up to 10 offers a day.' using hint = 'RATE_LIMIT';
  end if;

  select * into v_me from public.profiles where id = v_uid;
  select * into v_account from public.profiles where id = v_student.family_id;
  select * into v_subject from public.subjects where id = p_subject;
  insert into public.tutor_offers (tutor_id, student_id, subject_id, note) values (v_uid, p_student, p_subject, left(v_note, 300));
  v_thread := private.ensure_thread(v_uid, p_student, v_student.family_id);
  perform private.system_message(v_uid, p_student, v_student.family_id,
    format('%s offered to teach %s %s.%s Request a lesson from their profile if you''re interested.',
      private.short_name(v_me.full_name), v_student.first_name, v_subject.name,
      case when v_note is not null then ' Their note: “' || left(v_note, 300) || '”' else '' end), null);
  perform private.enqueue_email(v_account.email, v_account.full_name, 'tutor_offer', jsonb_build_object(
    'recipient_first', private.first_name(v_account.full_name), 'student_name', v_student.first_name,
    'tutor_name', private.short_name(v_me.full_name), 'tutor_id', v_uid, 'subject', v_subject.name,
    'note', v_note, 'thread_id', v_thread), 'tutor_offer:' || v_uid || ':' || p_student || ':' || current_date);
  perform private.guardian_fyi(p_student, 'tutor_offer', jsonb_build_object(
    'student_name', v_student.first_name, 'tutor_name', private.short_name(v_me.full_name), 'subject', v_subject.name,
    'note', v_note), 'tutor_offer:' || v_uid || ':' || p_student || ':' || current_date);
  perform private.audit('tutor.offer', 'student', p_student::text, jsonb_build_object('tutor', v_uid, 'subject', v_subject.name));
  return v_thread;
end $function$;

create or replace function public.tutor_propose_session(p_student uuid, p_subject uuid, p_start timestamp with time zone, p_minutes integer, p_note text DEFAULT NULL::text, p_weeks integer DEFAULT 1, p_attest boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_tutor public.tutor_profiles;
  v_tprof public.profiles;
  v_student public.students;
  v_fprof public.profiles;
  v_subject public.subjects;
  v_weeks int := coalesce(p_weeks, 1);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_series uuid;
  v_first uuid;
  v_id uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_last timestamptz;
begin
  select * into v_tutor from public.tutor_profiles where user_id = v_uid for update;
  if not found or v_tutor.status <> 'active' then
    raise exception 'Only active tutors can propose lessons.' using hint = 'FORBIDDEN';
  end if;
  if not coalesce(p_attest, false) then
    raise exception 'Please confirm you''ll follow the lesson rules.' using hint = 'ATTESTATION_REQUIRED';
  end if;
  if v_tutor.meet_url is null then
    raise exception 'Add your Google Meet link to your profile before proposing lessons.' using hint = 'MEET_REQUIRED';
  end if;
  if v_weeks not between 1 and private.max_upcoming() then
    raise exception 'Choose between 1 and % weekly lessons.', private.max_upcoming() using hint = 'BAD_INPUT';
  end if;
  select * into v_student from public.students where id = p_student and is_active;
  if not found or not private.has_consent(p_student) then raise exception 'Student not found.' using hint = 'NOT_FOUND'; end if;
  select * into v_subject from public.subjects where id = p_subject;
  if not exists (select 1 from public.student_subjects where student_id = p_student and subject_id = p_subject) then
    raise exception 'That student isn''t looking for help with that instrument.' using hint = 'SUBJECT_MISMATCH';
  end if;
  if not private.tutor_can_teach(v_uid, p_subject) then
    raise exception 'You can only teach instruments on your profile. Add this one there first.' using hint = 'SUBJECT_MISMATCH';
  end if;
  if not (p_minutes::smallint = any (v_tutor.session_minutes)) then
    raise exception 'You offer % minute lessons.', array_to_string(v_tutor.session_minutes, '/') using hint = 'DURATION_NOT_OFFERED';
  end if;
  if v_note is not null and private.message_violation(v_note, 'tutor') is not null then
    raise exception 'Your note can''t include %.', private.message_violation(v_note, 'tutor') using hint = 'MESSAGE_BLOCKED';
  end if;
  perform private.validate_slot(p_start, p_minutes);
  perform private.check_lead(v_uid, p_student, p_start);
  v_last := private.weekly_start(p_start, v_weeks - 1);
  if v_weeks > 1 and v_last > now() + interval '90 days' then
    raise exception 'Weekly lessons need to fit within the next 90 days — choose fewer weeks or an earlier start.' using hint = 'TOO_FAR';
  end if;

  -- New students count against the tutor's limit; current students don't.
  if not private.has_teachership(v_uid, p_student) then
    if not v_tutor.accepting_students then
      raise exception 'Turn on “Accepting new students” first.' using hint = 'TUTOR_NOT_ACCEPTING';
    end if;
    if private.active_student_count(v_uid) >= v_tutor.max_students then
      raise exception 'You''re at your student limit. Raise it on your profile to propose lessons to new students.' using hint = 'TUTOR_FULL';
    end if;
  end if;
  if exists (select 1 from public.sessions where tutor_id = v_uid and student_id = p_student and status = 'pending'
             and proposed_by = 'tutor' and start_at > now()) then
    raise exception 'You already proposed a time to this student. Wait for them to answer, or withdraw it first.' using hint = 'DUPLICATE';
  end if;
  if (select count(distinct coalesce(series_id, id)) from public.sessions
      where tutor_id = v_uid and proposed_by = 'tutor' and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You can propose up to 10 lessons a day.' using hint = 'RATE_LIMIT';
  end if;
  if (select count(distinct coalesce(series_id, id)) from public.sessions
      where student_id = p_student and status = 'pending' and start_at > now()) >= 5 then
    raise exception '% already has 5 open requests. Try again later.', v_student.first_name using hint = 'TOO_MANY_PENDING';
  end if;
  if private.upcoming_count(v_uid, p_student) + v_weeks > private.max_upcoming() then
    raise exception '%', case
      when private.upcoming_count(v_uid, p_student) >= private.max_upcoming()
        then format('This student already has %s lessons booked or asked for with you, the most at once. Propose the next one after a lesson happens.', private.max_upcoming())
      else format('You can propose %s more lesson%s to this student right now (up to %s ahead at once).',
                  private.max_upcoming() - private.upcoming_count(v_uid, p_student),
                  case when private.max_upcoming() - private.upcoming_count(v_uid, p_student) = 1 then '' else 's' end,
                  private.max_upcoming()) end
      using hint = 'TOO_MANY_BOOKED';
  end if;

  for k in 0 .. v_weeks - 1 loop
    v_start := private.weekly_start(p_start, k);
    v_end := v_start + make_interval(mins => p_minutes);
    perform private.validate_slot(v_start, p_minutes);
    if exists (
      select 1 from public.sessions
      where (tutor_id = v_uid or student_id = p_student) and status = 'scheduled'
        and tstzrange(start_at, end_at, '[)') && tstzrange(v_start, v_end, '[)')
    ) then
      raise exception '% overlaps a lesson that''s already booked. Please pick another time.',
        case when v_weeks > 1 then 'The lesson on ' || private.fmt_when(v_start) else 'That time' end using hint = 'SLOT_TAKEN';
    end if;
  end loop;

  if v_weeks > 1 then
    insert into public.lesson_series (tutor_id, student_id, family_id, subject_id, weeks)
    values (v_uid, p_student, v_student.family_id, p_subject, v_weeks) returning id into v_series;
  end if;
  for k in 0 .. v_weeks - 1 loop
    v_start := private.weekly_start(p_start, k);
    insert into public.sessions (tutor_id, student_id, family_id, subject_id, start_at, duration_minutes, end_at,
                                 status, proposed_by, request_note, series_id, series_index, proposer_attested_at)
    values (v_uid, p_student, v_student.family_id, p_subject, v_start, p_minutes, v_start + make_interval(mins => p_minutes),
            'pending', 'tutor', left(v_note, 300), v_series, case when v_series is not null then k + 1 end, now())
    returning id into v_id;
    v_first := coalesce(v_first, v_id);
    perform private.log_event(v_id, null, 'pending', v_start, coalesce(v_note, 'Proposed by the tutor'));
  end loop;

  select * into v_tprof from public.profiles where id = v_uid;
  select * into v_fprof from public.profiles where id = v_student.family_id;
  perform private.system_message(v_uid, p_student, v_student.family_id,
    case when v_weeks > 1
      then format('%s proposed weekly lessons: %s × %s-minute %s, %s, %s to %s. Accept, decline or suggest another time under Lessons.',
                  private.short_name(v_tprof.full_name), v_weeks, p_minutes, v_subject.name, private.fmt_weekly(p_start),
                  private.fmt_when(p_start), private.fmt_when(v_last))
      else format('%s proposed a %s-minute %s lesson on %s. Accept, decline or suggest another time under Lessons.',
                  private.short_name(v_tprof.full_name), p_minutes, v_subject.name, private.fmt_when(p_start)) end, v_first);
  perform private.enqueue_email(v_fprof.email, v_fprof.full_name, 'session_proposed', jsonb_build_object(
    'recipient_first', private.first_name(v_fprof.full_name), 'tutor_name', private.short_name(v_tprof.full_name),
    'student_name', v_student.first_name, 'subject', v_subject.name, 'when', private.fmt_when(p_start),
    'weekly', case when v_weeks > 1 then private.fmt_weekly(p_start) end, 'weeks', v_weeks,
    'until', case when v_weeks > 1 then private.fmt_when(v_last) end, 'minutes', p_minutes, 'note', v_note,
    'session_id', v_first), 'session_proposed:' || v_first);
  perform private.guardian_fyi(p_student, 'session_proposed', jsonb_build_object(
    'tutor_name', private.short_name(v_tprof.full_name), 'student_name', v_student.first_name, 'subject', v_subject.name,
    'when', private.fmt_when(p_start), 'weekly', case when v_weeks > 1 then private.fmt_weekly(p_start) end, 'weeks', v_weeks,
    'until', case when v_weeks > 1 then private.fmt_when(v_last) end, 'minutes', p_minutes, 'session_id', v_first, 'guardian', true),
    'session_proposed:guardian:' || v_first);
  perform private.audit('lesson.proposed', 'sessions', v_first::text, jsonb_build_object('student', p_student, 'weeks', v_weeks));
  return v_first;
end $function$;

create or replace function public.cancel_session(p_session uuid, p_reason text DEFAULT NULL::text, p_scope text DEFAULT 'one'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  s public.sessions;
  v_side text;
  v_other public.profiles;
  v_tprof public.profiles;
  v_student public.students;
  v_subject public.subjects;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  r record;
  v_n int := 0;
  v_late boolean := false;
begin
  select * into s from public.sessions where id = p_session for update;
  if not found then raise exception 'Lesson not found.' using hint = 'NOT_FOUND'; end if;
  if v_uid = s.tutor_id then v_side := 'tutor';
  elsif v_uid = s.family_id then v_side := 'family';
  else raise exception 'Lesson not found.' using hint = 'NOT_FOUND';
  end if;
  if coalesce(p_scope, 'one') not in ('one', 'rest') then raise exception 'Unknown option.' using hint = 'BAD_INPUT'; end if;
  if s.status not in ('pending', 'scheduled') then
    raise exception 'Only upcoming lessons can be cancelled.' using hint = 'NOT_CANCELLABLE';
  end if;
  if s.status = 'scheduled' and s.start_at <= now() then
    raise exception 'This lesson has already started. If it didn''t happen, the tutor can log it as "did not happen".'
      using hint = 'ALREADY_STARTED';
  end if;
  if v_reason is not null and private.message_violation(v_reason) is not null then
    raise exception 'Your note can''t include %.', private.message_violation(v_reason) using hint = 'MESSAGE_BLOCKED';
  end if;

  for r in
    select * from public.sessions
    where (id = s.id or (p_scope = 'rest' and s.series_id is not null and series_id = s.series_id and start_at >= s.start_at))
      and status in ('pending', 'scheduled') and start_at > now()
    order by start_at
    for update
  loop
    update public.sessions set status = 'cancelled', cancel_reason = left(v_reason, 300), cancelled_by = v_uid where id = r.id;
    perform private.log_event(r.id, r.status, 'cancelled', r.start_at, v_reason);
    v_late := v_late or (r.status = 'scheduled' and r.start_at < now() + interval '24 hours');
    v_n := v_n + 1;
  end loop;
  -- Nothing was cancelled, so nobody may be told that something was.
  if v_n = 0 then
    raise exception 'This request already ran out of time, so there''s nothing to cancel.' using hint = 'EXPIRED';
  end if;

  select * into v_tprof from public.profiles where id = s.tutor_id;
  select * into v_student from public.students where id = s.student_id;
  select * into v_subject from public.subjects where id = s.subject_id;
  select * into v_other from public.profiles where id = case when v_side = 'tutor' then s.family_id else s.tutor_id end;
  perform private.system_message(s.tutor_id, s.student_id, s.family_id,
    case when v_n > 1
      then format('%s lessons from %s on were cancelled%s.', v_n, private.fmt_when(s.start_at),
                  case when v_late then ' (less than 24 hours’ notice for the first)' else '' end)
      else format('%s for %s was cancelled%s.',
        case when s.status = 'pending' then 'The request' else 'The lesson' end,
        private.fmt_when(s.start_at),
        case when v_late then ' (less than 24 hours’ notice)' else '' end) end, s.id);
  perform private.enqueue_email(v_other.email, v_other.full_name, 'session_cancelled', jsonb_build_object(
    'recipient_first', private.first_name(v_other.full_name),
    'other_name', case when v_side = 'tutor' then private.short_name(v_tprof.full_name) else v_student.first_name end,
    'student_name', v_student.first_name, 'subject', v_subject.name, 'when', private.fmt_when(s.start_at),
    'count', v_n, 'reason', v_reason, 'session_id', s.id), 'session_cancelled:' || s.id);
  return v_n;
end $function$;

create or replace function public.respond_session(p_session uuid, p_action text, p_start timestamp with time zone DEFAULT NULL::timestamp with time zone, p_minutes integer DEFAULT NULL::integer, p_note text DEFAULT NULL::text)
 RETURNS session_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  s public.sessions;
  v_side text;
  v_tutor public.tutor_profiles;
  v_tprof public.profiles;
  v_fprof public.profiles;
  v_student public.students;
  v_subject public.subjects;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_minutes int;
  v_other public.profiles;
  v_ids uuid[];
  v_n int;
  v_first timestamptz;
  v_last timestamptz;
  v_dates jsonb;
  r record;
  k int;
  v_start timestamptz;
begin
  select * into s from public.sessions where id = p_session for update;
  if not found then raise exception 'Lesson not found.' using hint = 'NOT_FOUND'; end if;
  if v_uid = s.tutor_id then v_side := 'tutor';
  elsif v_uid = s.family_id then v_side := 'family';
  else raise exception 'Lesson not found.' using hint = 'NOT_FOUND';
  end if;
  if s.status <> 'pending' then
    raise exception 'This request has already been answered.' using hint = 'NOT_PENDING';
  end if;
  if s.start_at <= now() or coalesce(s.respond_by, s.start_at) <= now() then
    raise exception 'This request ran out of time. Please send a new one.' using hint = 'EXPIRED';
  end if;
  if v_side = s.proposed_by then
    raise exception 'You proposed this time — waiting on the other side to respond.' using hint = 'NOT_YOUR_TURN';
  end if;
  if v_note is not null and private.message_violation(v_note) is not null then
    raise exception 'Your note can''t include %.', private.message_violation(v_note) using hint = 'MESSAGE_BLOCKED';
  end if;

  -- A weekly series is answered as a whole: every still-upcoming pending week.
  select array_agg(x.id order by x.start_at), min(x.start_at), max(x.start_at)
  into v_ids, v_first, v_last
  from (select id, start_at from public.sessions
        where (id = s.id or (s.series_id is not null and series_id = s.series_id))
          and status = 'pending' and start_at > now()
        for update) x;
  v_n := cardinality(v_ids);

  select * into v_tutor from public.tutor_profiles where user_id = s.tutor_id;
  select * into v_tprof from public.profiles where id = s.tutor_id;
  select * into v_fprof from public.profiles where id = s.family_id;
  select * into v_student from public.students where id = s.student_id;
  select * into v_subject from public.subjects where id = s.subject_id;
  v_other := case when v_side = 'tutor' then v_fprof else v_tprof end;

  if p_action = 'accept' then
    -- Serialize accepts for this tutor, and read their status and limits again once it's our turn:
    -- they may have been paused, or changed their student limit, while we waited.
    select * into v_tutor from public.tutor_profiles where user_id = s.tutor_id for update;
    if v_tutor.status <> 'active' then
      raise exception 'This tutor is not available right now.' using hint = 'TUTOR_UNAVAILABLE';
    end if;
    if not private.has_consent(s.student_id) then
      raise exception 'Parent consent is no longer on file for this student.' using hint = 'CONSENT_REQUIRED';
    end if;
    if v_tutor.meet_url is null then
      raise exception 'Add your Google Meet link to your profile before accepting lessons.' using hint = 'MEET_REQUIRED';
    end if;
    if not private.has_teachership(s.tutor_id, s.student_id)
       and private.active_student_count(s.tutor_id) >= v_tutor.max_students then
      raise exception 'This tutor has reached their student limit, so this request can''t be booked.' using hint = 'TUTOR_FULL';
    end if;
    for r in select id, start_at from public.sessions where id = any (v_ids) order by start_at loop
      begin
        update public.sessions set status = 'scheduled' where id = r.id;
      exception when exclusion_violation then
        raise exception '% now overlaps another booked lesson. Suggest a different time instead.',
          case when v_n > 1 then 'The lesson on ' || private.fmt_when(r.start_at) else 'That time' end using hint = 'SLOT_TAKEN';
      end;
      perform private.log_event(r.id, 'pending', 'scheduled', r.start_at, v_note);
    end loop;
    select jsonb_agg(jsonb_build_object('start_iso', start_at, 'end_iso', end_at, 'session_id', id) order by start_at)
    into v_dates from public.sessions where id = any (v_ids);
    perform private.system_message(s.tutor_id, s.student_id, s.family_id,
      case when v_n > 1
        then format('%s weekly %s lessons booked, %s, %s to %s. Join from the lesson card when it’s time.',
                    v_n, v_subject.name, private.fmt_weekly(v_first), private.fmt_when(v_first), private.fmt_when(v_last))
        else format('Lesson booked: %s on %s. Join from the lesson card when it’s time.', v_subject.name, private.fmt_when(v_first)) end, s.id);
    perform private.enqueue_email(v_tprof.email, v_tprof.full_name, 'session_booked', jsonb_build_object(
      'recipient_first', private.first_name(v_tprof.full_name), 'role', 'tutor',
      'other_name', v_student.first_name, 'student_name', v_student.first_name, 'subject', v_subject.name,
      'when', private.fmt_when(v_first), 'weekly', case when v_n > 1 then private.fmt_weekly(v_first) end, 'weeks', v_n,
      'until', case when v_n > 1 then private.fmt_when(v_last) end, 'dates', v_dates,
      'minutes', s.duration_minutes, 'session_id', s.id), 'session_booked:tutor:' || s.id);
    perform private.enqueue_email(v_fprof.email, v_fprof.full_name, 'session_booked', jsonb_build_object(
      'recipient_first', private.first_name(v_fprof.full_name), 'role', 'family',
      'other_name', private.short_name(v_tprof.full_name), 'student_name', v_student.first_name, 'subject', v_subject.name,
      'when', private.fmt_when(v_first), 'weekly', case when v_n > 1 then private.fmt_weekly(v_first) end, 'weeks', v_n,
      'until', case when v_n > 1 then private.fmt_when(v_last) end, 'dates', v_dates,
      'minutes', s.duration_minutes, 'session_id', s.id), 'session_booked:family:' || s.id);
    perform private.guardian_fyi(s.student_id, 'session_booked', jsonb_build_object(
      'role', 'guardian', 'other_name', private.short_name(v_tprof.full_name), 'student_name', v_student.first_name,
      'subject', v_subject.name, 'when', private.fmt_when(v_first), 'weekly', case when v_n > 1 then private.fmt_weekly(v_first) end,
      'weeks', v_n, 'until', case when v_n > 1 then private.fmt_when(v_last) end, 'dates', v_dates,
      'minutes', s.duration_minutes, 'session_id', s.id), 'session_booked:' || s.id);
    return 'scheduled';

  elsif p_action = 'decline' then
    update public.sessions set status = 'declined', decline_reason = left(v_note, 300) where id = any (v_ids);
    for r in select id, start_at from public.sessions where id = any (v_ids) loop
      perform private.log_event(r.id, 'pending', 'declined', r.start_at, v_note);
    end loop;
    perform private.system_message(s.tutor_id, s.student_id, s.family_id,
      case when v_n > 1 then format('The weekly lessons request (%s, from %s) was declined.', private.fmt_weekly(v_first), private.fmt_when(v_first))
           else format('The request for %s was declined.', private.fmt_when(v_first)) end, s.id);
    perform private.enqueue_email(v_other.email, v_other.full_name, 'session_declined', jsonb_build_object(
      'recipient_first', private.first_name(v_other.full_name),
      'other_name', case when v_side = 'tutor' then private.short_name(v_tprof.full_name) else v_student.first_name end,
      'student_name', v_student.first_name, 'subject', v_subject.name, 'when', private.fmt_when(v_first),
      'weeks', v_n, 'weekly', case when v_n > 1 then private.fmt_weekly(v_first) end,
      'reason', v_note, 'session_id', s.id), 'session_declined:' || s.id);
    return 'declined';

  elsif p_action = 'counter' then
    if s.proposal_round >= 8 then
      raise exception 'This request has gone back and forth a lot. Please decline and start a new request.' using hint = 'TOO_MANY_ROUNDS';
    end if;
    v_minutes := coalesce(p_minutes, s.duration_minutes);
    if not (v_minutes::smallint = any (v_tutor.session_minutes)) then
      raise exception 'This tutor offers % minute lessons.', array_to_string(v_tutor.session_minutes, '/') using hint = 'DURATION_NOT_OFFERED';
    end if;
    perform private.validate_slot(p_start, v_minutes);
    perform private.check_lead(s.tutor_id, s.student_id, p_start);
    if p_start = v_first and v_minutes = s.duration_minutes then
      raise exception 'Pick a different time to suggest.' using hint = 'SAME_TIME';
    end if;
    if v_n > 1 and private.weekly_start(p_start, v_n - 1) > now() + interval '90 days' then
      raise exception 'Weekly lessons need to fit within the next 90 days — suggest an earlier start.' using hint = 'TOO_FAR';
    end if;
    k := 0;
    for r in select id from public.sessions where id = any (v_ids) order by start_at loop
      v_start := private.weekly_start(p_start, k);
      perform private.validate_slot(v_start, v_minutes);
      if exists (
        select 1 from public.sessions
        where (tutor_id = s.tutor_id or student_id = s.student_id) and status = 'scheduled' and not (id = any (v_ids))
          and tstzrange(start_at, end_at, '[)') && tstzrange(v_start, v_start + make_interval(mins => v_minutes), '[)')
      ) then
        raise exception '% overlaps a lesson that''s already booked.',
          case when v_n > 1 then 'The lesson on ' || private.fmt_when(v_start) else 'That time' end using hint = 'SLOT_TAKEN';
      end if;
      update public.sessions set
        start_at = v_start, duration_minutes = v_minutes, end_at = v_start + make_interval(mins => v_minutes),
        proposed_by = v_side, proposal_round = proposal_round + 1, request_note = left(v_note, 300)
      where id = r.id;
      perform private.log_event(r.id, 'pending', 'pending', v_start, coalesce(v_note, 'New time suggested'));
      k := k + 1;
    end loop;
    perform private.system_message(s.tutor_id, s.student_id, s.family_id,
      case when v_n > 1 then format('New time suggested for the weekly lessons: %s-minute lessons, %s, starting %s.',
                                    v_minutes, private.fmt_weekly(p_start), private.fmt_when(p_start))
           else format('New time suggested: %s-minute lesson on %s.', v_minutes, private.fmt_when(p_start)) end, s.id);
    perform private.enqueue_email(v_other.email, v_other.full_name, 'session_countered', jsonb_build_object(
      'recipient_first', private.first_name(v_other.full_name),
      'other_name', case when v_side = 'tutor' then private.short_name(v_tprof.full_name) else v_student.first_name end,
      'student_name', v_student.first_name, 'subject', v_subject.name, 'when', private.fmt_when(p_start),
      'weeks', v_n, 'weekly', case when v_n > 1 then private.fmt_weekly(p_start) end,
      'minutes', v_minutes, 'note', v_note, 'session_id', s.id),
      'session_countered:' || s.id || ':' || (s.proposal_round + 1));
    return 'pending';
  else
    raise exception 'Unknown action.' using hint = 'BAD_INPUT';
  end if;
end $function$;

-- ===========================================================================
-- 4. What each table is for (shown in the Supabase Table Editor)
-- ===========================================================================

-- People
comment on table public.profiles is 'PEOPLE · One row per account: parents, students with their own account, tutors, reviewers and admins.';
comment on table public.students is 'PEOPLE · The middle schoolers who take lessons. Each one belongs to a family account.';
comment on table public.guardians is 'PEOPLE · The parent linked to a student who made their own account, and the link we emailed them.';
comment on table public.tutor_profiles is 'PEOPLE · The high school volunteers: availability, limits, approval status and their parent''s approval.';
comment on table public.tutor_guardian_links is 'PEOPLE · Private links emailed to a tutor''s parent so they can approve the volunteering.';
comment on table public.tutor_verifications is 'PEOPLE · The automatic checks run on each tutor before they can teach.';
comment on table public.known_devices is 'PEOPLE · Devices an account has signed in from, for new-sign-in alerts.';
comment on table public.push_subscriptions is 'PEOPLE · Browsers that turned on notifications.';
comment on table public.parent_invites is 'PEOPLE · Invitations a student sent asking a parent to sign them up.';

-- Instruments and matching
comment on table public.subjects is 'MATCHING · Every instrument in the program.';
comment on table public.student_subjects is 'MATCHING · Which instrument each student plays, and their level. Matching starts here.';
comment on table public.tutor_subjects is 'MATCHING · Which instruments each tutor teaches, and to which levels. A student and tutor only match on the same instrument.';
comment on table public.tutor_offers is 'MATCHING · A tutor offered to teach a student. The family decides.';
comment on table public.instrument_waitlist is 'MATCHING · Signed-up students waiting for a tutor who plays their instrument.';
comment on table public.interest_signups is 'MATCHING · The public waitlist: people without an account who want an email when a tutor joins.';

-- Safety
comment on table public.consents is 'SAFETY · The signed parent consent form (waiver) for each student. No lesson can be booked without one.';
comment on table public.incidents is 'SAFETY · Concerns reported by families, tutors or staff, and how they were resolved.';
comment on table public.moderation_flags is 'SAFETY · Messages or profiles the safety checks want a person to look at.';
comment on table public.moderation_runs is 'SAFETY · A log of each time the safety checks ran.';
comment on table public.message_blocks is 'SAFETY · Messages stopped before they were sent, for example because they had a phone number in them.';
comment on table public.audit_log is 'SAFETY · A permanent record of important actions: who did what, and when.';

-- Lessons
comment on table public.sessions is 'LESSONS · Every lesson, from the first request to the confirmed volunteer hour.';
comment on table public.session_events is 'LESSONS · The history of each lesson: requested, booked, moved, cancelled, finished.';
comment on table public.lesson_series is 'LESSONS · Groups weekly lessons that were booked together.';
comment on table public.teacherships is 'LESSONS · Which tutor is teaching which student right now.';
comment on table public.assignments is 'LESSONS · Practice tasks and notes a tutor gives a student.';
comment on table public.practice_checks is 'LESSONS · Each day a student ticked off a practice task.';

-- Messages and email
comment on table public.threads is 'MESSAGES · One conversation per tutor and student. Parents can read all of it.';
comment on table public.messages is 'MESSAGES · The messages inside each conversation.';
comment on table public.message_templates is 'MESSAGES · Ready-made quick messages.';
comment on table public.admin_communication_threads is 'MESSAGES · Conversations between staff and a family.';
comment on table public.admin_communication_messages is 'MESSAGES · The messages inside each staff conversation.';
comment on table public.updates is 'MESSAGES · The "what''s new" feed inside the app.';
comment on table public.update_email_log is 'MESSAGES · When each person was last emailed about updates, so nobody gets too many.';
comment on table public.email_outbox is 'MESSAGES · Every email the site sends, and whether it arrived at the mail service.';
comment on table public.email_codes is 'MESSAGES · Sign-in codes waiting to be used (stored scrambled).';
comment on table public.email_code_sends is 'MESSAGES · How often codes were requested, to stop abuse.';
comment on table public.contact_messages is 'MESSAGES · Messages from the public contact form.';
comment on table public.form_contacts is 'MESSAGES · People who filled in an interest form, for outreach emails.';
comment on table public.outreach_campaigns is 'MESSAGES · Outreach emails staff have sent.';

-- Settings
comment on table public.app_settings is 'SETTINGS · One row of program-wide settings, such as the current consent form version.';
comment on table public.partners is 'SETTINGS · The charity partner the program supports.';

comment on column public.students.notes is 'One short sentence about the student, written by the family. Only a tutor they are talking to can read it.';
comment on column public.students.availability is 'When the student is usually free (thu_evening = Thursday evening). Optional: empty means not answered yet.';
comment on column public.students.goals is 'Optional. What the student wants to work on.';
comment on column public.students.learning_style is 'Optional. How the student likes lessons to run.';
comment on column public.student_subjects.years_playing is 'Optional. Empty means not asked, 0 means under a year.';
comment on column public.subjects.related_group is 'No longer used. Students and tutors only match on the same instrument.';
comment on column public.sessions.status is 'pending = requested · scheduled = booked · completed = tutor logged it · confirmed = family agreed · verified = volunteer hours counted.';

-- ===========================================================================
-- 5. The overview
-- ===========================================================================

-- Shared by the name-free views below and the admin console, so both always show the same status.
create view private.board_students as
  select s.id as student_id, s.family_id, s.first_name, s.grade, s.created_at,
    'Student ' || lpad(row_number() over (order by s.created_at, s.id)::text, 3, '0') as label,
    (select string_agg(sub.name, ', ' order by sub.name) from public.student_subjects ss join public.subjects sub on sub.id = ss.subject_id where ss.student_id = s.id) as instruments,
    (select string_agg(initcap(ss.level::text), ', ' order by sub.name) from public.student_subjects ss join public.subjects sub on sub.id = ss.subject_id where ss.student_id = s.id) as levels,
    private.has_consent(s.id) as waiver,
    (select count(*) from public.teacherships t where t.student_id = s.id and t.status = 'active')::int as tutors,
    (select count(*) from public.sessions x where x.student_id = s.id and x.status in ('completed', 'confirmed', 'verified'))::int as lessons_done,
    (select min(x.start_at) from public.sessions x where x.student_id = s.id and x.status = 'scheduled' and x.end_at > now()) as next_lesson,
    case
      when not s.is_active then 'Inactive'
      when p.onboarded_at is null then 'Finishing sign-up'
      when not private.has_consent(s.id) then 'Waiting for signed waiver'
      when exists (select 1 from public.sessions x where x.student_id = s.id and x.status in ('completed', 'confirmed', 'verified')) then 'Taking lessons'
      when exists (select 1 from public.sessions x where x.student_id = s.id and x.status = 'scheduled') then 'First lesson booked'
      when exists (select 1 from public.sessions x where x.student_id = s.id and x.status = 'pending' and x.start_at > now()) then 'Lesson requested'
      when exists (select 1 from public.student_subjects ss join public.tutor_subjects ts on ts.subject_id = ss.subject_id
                   join public.tutor_profiles tp on tp.user_id = ts.tutor_id
                   where ss.student_id = s.id and tp.status = 'active' and tp.accepting_students
                     and private.active_student_count(tp.user_id) < tp.max_students) then 'Ready to book'
      else 'Waiting for a tutor to join'
    end as status
  from public.students s join public.profiles p on p.id = s.family_id;

create view private.board_tutors as
  select tp.user_id as tutor_id, p.full_name, tp.grade, p.created_at,
    'Tutor ' || lpad(row_number() over (order by p.created_at, p.id)::text, 3, '0') as label,
    (select string_agg(sub.name, ', ' order by sub.name) from public.tutor_subjects ts join public.subjects sub on sub.id = ts.subject_id where ts.tutor_id = tp.user_id) as instruments,
    private.active_student_count(tp.user_id) as students, tp.max_students::int as max_students,
    (select count(*) from public.sessions x where x.tutor_id = tp.user_id and x.status in ('completed', 'confirmed', 'verified'))::int as lessons_done,
    (select coalesce(sum(x.duration_minutes), 0) from public.sessions x where x.tutor_id = tp.user_id and x.status = 'verified')::int as verified_minutes,
    case
      when tp.status = 'removed' then 'Removed'
      when tp.status = 'paused' then 'Paused'
      when p.onboarded_at is null then 'Finishing sign-up'
      when tp.status = 'pending' and tp.guardian_approved_at is null then 'Waiting for their parent''s OK'
      when tp.status = 'pending' then 'Being checked'
      when not tp.accepting_students then 'Not taking new students'
      when private.active_student_count(tp.user_id) >= tp.max_students then 'Full'
      else 'Ready to teach'
    end as status
  from public.tutor_profiles tp join public.profiles p on p.id = tp.user_id;

create view private.board_lessons as
  select x.id as session_id, x.start_at, x.duration_minutes, x.created_at, st.student_id, st.first_name, t.tutor_id, t.full_name,
    'Lesson ' || lpad(row_number() over (order by x.created_at, x.start_at, x.id)::text, 4, '0') as label,
    st.label as student, t.label as tutor, sub.name as instrument,
    to_char(x.start_at at time zone 'America/New_York', 'Dy, Mon FMDD, YYYY · FMHH12:MI AM') as when_text,
    case x.status
      when 'pending' then case when x.start_at <= now() then 'Expired' else 'Requested' end
      when 'scheduled' then case when x.end_at <= now() then 'Waiting for tutor''s log' else 'Booked' end
      when 'completed' then 'Finished'
      when 'confirmed' then 'Confirmed by family'
      when 'verified' then 'Hours counted'
      else initcap(x.status::text)
    end as status
  from public.sessions x
  join private.board_students st on st.student_id = x.student_id
  join private.board_tutors t on t.tutor_id = x.tutor_id
  join public.subjects sub on sub.id = x.subject_id;

create view private.board_instruments as
  with c as (
    select sub.id, sub.name, sub.family,
      (select count(*) from public.student_subjects ss join public.students s on s.id = ss.student_id where ss.subject_id = sub.id and s.is_active)::int as students,
      (select count(*) from public.tutor_subjects ts join public.tutor_profiles tp on tp.user_id = ts.tutor_id where ts.subject_id = sub.id and tp.status = 'active')::int as tutors,
      (select count(*) from public.tutor_subjects ts join public.tutor_profiles tp on tp.user_id = ts.tutor_id where ts.subject_id = sub.id and tp.status = 'pending')::int as joining,
      (select count(*) from public.interest_signups i where i.subject_id = sub.id and i.notified_at is null)::int as waitlist
    from public.subjects sub
  )
  select name, initcap(family) as family, students, tutors, joining, waitlist,
    case when tutors > 0 then 'Covered'
         when joining > 0 then 'Tutor joining'
         else 'Needs a tutor' end as status
  from c where students + tutors + joining + waitlist > 0;

create view private.board_totals as
  select * from (values
    (1, 'Students signed up', (select count(*) from public.students where is_active), 'Middle schoolers with a profile'),
    (2, 'Waivers signed', (select count(*) from public.students s where s.is_active and private.has_consent(s.id)), 'Parents who signed the consent form'),
    (3, 'Tutors signed up', (select count(*) from public.tutor_profiles where status <> 'removed'), 'High school volunteers with an account'),
    (4, 'Tutors ready to teach', (select count(*) from public.tutor_profiles where status = 'active'), 'Approved by their parent and our checks'),
    (5, 'Students with a tutor', (select count(distinct student_id) from public.teacherships where status = 'active'), 'Working with a tutor now'),
    (6, 'Lessons requested', (select count(*) from public.sessions where status = 'pending' and start_at > now()), 'Waiting for a yes'),
    (7, 'Lessons booked', (select count(*) from public.sessions where status = 'scheduled'), 'On the calendar'),
    (8, 'Lessons finished', (select count(*) from public.sessions where status in ('completed', 'confirmed', 'verified')), 'Taught so far'),
    (9, 'Volunteer hours counted', (select round(coalesce(sum(duration_minutes), 0) / 60.0, 1) from public.sessions where status = 'verified'), 'Confirmed by the family and verified'),
    (10, 'Instruments covered', (select count(*) from private.board_instruments where status = 'Covered'), 'At least one tutor ready to teach it'),
    (11, 'Instruments needing a tutor', (select count(*) from private.board_instruments where status <> 'Covered'), 'Somebody is waiting, nobody can teach it yet')
  ) as t(position, label, total, meaning);

revoke all on private.board_students, private.board_tutors, private.board_lessons, private.board_instruments, private.board_totals
  from public, anon, authenticated, service_role;

-- Pick the "overview" schema in the Supabase Table Editor to see these. No names, emails, phones, schools or
-- notes, so a screenshot is safe to share. Not reachable from the website: no role but the dashboard's can use it.
create schema overview;
comment on schema overview is 'The whole program at a glance. No names or contact details, so it is safe to screenshot.';
revoke all on schema overview from public, anon, authenticated, service_role;

create view overview.program_totals as
  select position as "#", label as "What we count", total as "Total", meaning as "What it means" from private.board_totals order by position;
comment on view overview.program_totals is 'START HERE · The whole program in eleven numbers, live.';

create view overview.students as
  select label as "Student", grade as "Grade", instruments as "Instrument", levels as "Level",
    case when waiver then 'Signed' else 'Not yet' end as "Waiver",
    tutors as "Tutors", lessons_done as "Lessons finished", status as "Status", created_at::date as "Joined"
  from private.board_students order by label;
comment on view overview.students is 'Every student and where they are: signed up, waiting, booked or taking lessons. No names.';

create view overview.tutors as
  select label as "Tutor", grade as "Grade", instruments as "Teaches", students as "Students now", max_students as "Most students",
    lessons_done as "Lessons finished", round(verified_minutes / 60.0, 1) as "Volunteer hours", status as "Status", created_at::date as "Joined"
  from private.board_tutors order by label;
comment on view overview.tutors is 'Every volunteer tutor, what they teach and whether they can take students. No names.';

create view overview.lessons as
  select label as "Lesson", when_text as "When (Eastern)", student as "Student", tutor as "Tutor", instrument as "Instrument",
    duration_minutes as "Minutes", status as "Status"
  from private.board_lessons order by label;
comment on view overview.lessons is 'Every lesson and which student and tutor it joins. The labels match the students and tutors views.';

create view overview.instruments as
  select name as "Instrument", family as "Family", students as "Students", tutors as "Tutors ready", joining as "Tutors joining",
    waitlist as "On the waitlist", status as "Status"
  from private.board_instruments order by name;
comment on view overview.instruments is 'Supply and demand for each instrument: which ones still need a tutor.';

revoke all on all tables in schema overview from public, anon, authenticated, service_role;

-- The same board for the admin console. It adds names (the console can hide them), so it is for admins only.
create or replace function public.admin_program_board()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'totals', (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'total', total, 'meaning', meaning) order by position), '[]'::jsonb) from private.board_totals),
    'instruments', (select coalesce(jsonb_agg(to_jsonb(i) order by i.name), '[]'::jsonb) from private.board_instruments i),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'name', first_name, 'person', family_id, 'grade', grade,
        'instruments', instruments, 'levels', levels, 'waiver', waiver, 'tutors', tutors, 'lessons', lessons_done,
        'next_lesson', next_lesson, 'status', status, 'joined', created_at) order by created_at desc), '[]'::jsonb)
      from (select * from private.board_students order by created_at desc limit 500) s),
    'tutors', (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'name', full_name, 'person', tutor_id, 'grade', grade,
        'instruments', instruments, 'students', students, 'max_students', max_students, 'lessons', lessons_done,
        'minutes', verified_minutes, 'status', status, 'joined', created_at) order by created_at desc), '[]'::jsonb)
      from (select * from private.board_tutors order by created_at desc limit 500) t),
    'lessons', (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'when', when_text, 'student', student, 'student_name', first_name,
        'tutor', tutor, 'tutor_name', full_name, 'instrument', instrument, 'minutes', duration_minutes, 'status', status) order by start_at desc), '[]'::jsonb)
      from (select * from private.board_lessons order by start_at desc limit 200) l)
  );
end $$;
revoke all on function public.admin_program_board() from public, anon;
grant execute on function public.admin_program_board() to authenticated;
