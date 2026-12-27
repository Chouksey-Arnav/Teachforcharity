-- ===========================================================================
-- The admin does the matching
--
--   * One switch, app_settings.self_matching, is OFF: families can't browse or
--     request tutors, and tutors can't browse or offer to teach students. Only
--     a pair the admin made can see each other, message and book. Nothing was
--     deleted; to go back:  update public.app_settings set self_matching = true;
--   * admin_match_board: everything the Approve, Match and Messages pages show.
--   * admin_match / admin_unmatch: make or end a pair (a teachership, the same
--     row a first lesson has always created), and tell both sides.
--   * Program messages reach tutors too, and are emailed. A tutor's parent gets
--     a copy of what the program writes.
--   * admin_remind_tutor_parent: resend the approval email to a tutor's parent.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. The switch
-- ---------------------------------------------------------------------------
alter table public.app_settings add column self_matching boolean not null default false;

create function private.self_matching()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select self_matching from public.app_settings), false)
$$;
revoke execute on function private.self_matching() from public, anon, authenticated;

select private.patch_function('public.get_public_config()'::regprocedure,
  $o$'require_tutor_approval', a.require_tutor_approval,$o$,
  $n$'require_tutor_approval', a.require_tutor_approval,
    'self_matching', a.self_matching,$n$);

-- Families see only their own tutors. Tutors and admins still see the directory.
select private.patch_function('public.list_tutors(uuid[],text,integer,integer,uuid)'::regprocedure,
  $o$    and tp.status = 'active'
    and p.onboarded_at is not null$o$,
  $n$    and tp.status = 'active'
    and p.onboarded_at is not null
    and ((select private.self_matching())
         or not exists (select 1 from public.profiles me where me.id = (select auth.uid()) and me.role = 'family')
         or exists (select 1 from public.teacherships x where x.tutor_id = tp.user_id and x.family_id = (select auth.uid()) and x.status = 'active'))$n$);

select private.patch_function('public.list_students_for_tutor(uuid[],text,integer,integer,uuid)'::regprocedure,
  $o$  where s.is_active and f.onboarded_at is not null and private.has_consent(s.id)$o$,
  $n$  where s.is_active and f.onboarded_at is not null and private.has_consent(s.id)
    and ((select private.self_matching()) or private.has_teachership(me.user_id, s.id))$n$);

select private.patch_function('public.request_session(uuid,uuid,uuid,timestamp with time zone,integer,text,integer)'::regprocedure,
  $o$  if not private.has_teachership(p_tutor, p_student) then
    if not v_tutor.accepting_students then$o$,
  $n$  if not private.has_teachership(p_tutor, p_student) then
    if not private.self_matching() then
      raise exception 'The program team matches students with tutors. You can book as soon as they match you with this tutor.' using hint = 'NOT_MATCHED';
    end if;
    if not v_tutor.accepting_students then$n$);

select private.patch_function('public.tutor_propose_session(uuid,uuid,timestamp with time zone,integer,text,integer,boolean)'::regprocedure,
  $o$  if not private.has_teachership(v_uid, p_student) then
    if not v_tutor.accepting_students then$o$,
  $n$  if not private.has_teachership(v_uid, p_student) then
    if not private.self_matching() then
      raise exception 'The program team matches students with tutors. You can propose times as soon as they match you with this student.' using hint = 'NOT_MATCHED';
    end if;
    if not v_tutor.accepting_students then$n$);

select private.patch_function('public.tutor_offer(uuid,uuid,text)'::regprocedure,
  $o$  if not t.accepting_students then$o$,
  $n$  if not private.self_matching() then
    raise exception 'The program team matches students with tutors, so offers are turned off.' using hint = 'NOT_MATCHED';
  end if;
  if not t.accepting_students then$n$);

select private.patch_function('public.start_thread(uuid,uuid)'::regprocedure,
  $o$  return private.ensure_thread(p_tutor, p_student, auth.uid());$o$,
  $n$  if not private.self_matching() and not private.has_teachership(p_tutor, p_student) then
    raise exception 'You can message a tutor once the program team matches you with them.' using hint = 'NOT_MATCHED';
  end if;
  return private.ensure_thread(p_tutor, p_student, auth.uid());$n$);

-- When a pair ends, their conversation stays readable but closes.
select private.patch_function('public.send_message(uuid,text,text)'::regprocedure,
  $o$  if not private.has_consent(th.student_id) then$o$,
  $n$  if not private.self_matching() and not private.has_teachership(th.tutor_id, th.student_id) then
    raise exception 'This conversation is closed because you''re no longer matched. You can still read it.' using hint = 'NOT_MATCHED';
  end if;
  if not private.has_consent(th.student_id) then$n$);

-- "A tutor just joined, go and pick them" is no use to a family that can't pick.
-- They stay on the waitlist, where the admin sees them, until they're matched.
select private.patch_function('private.notify_waitlist(uuid)'::regprocedure,
  $o$  if not exists (select 1 from public.tutor_profiles where user_id = p_tutor and status = 'active' and accepting_students) then$o$,
  $n$  if not private.self_matching() or not exists (select 1 from public.tutor_profiles where user_id = p_tutor and status = 'active' and accepting_students) then$n$);

-- A match shows in Updates like every other email about your own account.
select private.patch_function('private.outbox_to_updates()'::regprocedure,
  $o$'session_moved', 'teachership_ended'$o$,
  $n$'session_moved', 'teachership_ended', 'match_made'$n$);

-- ---------------------------------------------------------------------------
-- 2. Matching
-- ---------------------------------------------------------------------------
create function public.admin_match_board()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'students', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.first_name, 'grade', s.grade, 'county', s.county, 'notes', s.notes,
        'family_id', s.family_id, 'family_name', p.full_name, 'family_email', p.email,
        'consent', private.has_consent(s.id), 'can_message', private.comms_eligible(s.id),
        'availability', to_jsonb(s.availability), 'goals', to_jsonb(s.goals), 'joined', s.created_at,
        'subjects', (select coalesce(jsonb_agg(jsonb_build_object('id', sub.id, 'name', sub.name, 'level', ss.level,
            -- Covered: a current tutor teaches it, so it can be booked today.
            'covered', exists (select 1 from public.teacherships t
                               where t.student_id = s.id and t.status = 'active' and private.tutor_can_teach(t.tutor_id, sub.id))) order by sub.name), '[]'::jsonb)
          from public.student_subjects ss join public.subjects sub on sub.id = ss.subject_id where ss.student_id = s.id)
      ) order by s.created_at, s.id), '[]'::jsonb)
      from public.students s join public.profiles p on p.id = s.family_id
      where s.is_active and p.role = 'family'),
    'tutors', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.user_id, 'name', p.full_name, 'email', p.email, 'status', t.status, 'onboarded', p.onboarded_at is not null,
        'grade', t.grade, 'school', t.school, 'county', t.county, 'accepting', t.accepting_students,
        'parent_name', t.guardian_name, 'parent_email', t.guardian_email, 'parent_approved', t.guardian_approved_at is not null,
        'parent_asked_at', t.guardian_last_invited_at,
        'has_times', cardinality(t.availability) > 0, 'has_meet', t.meet_url is not null, 'check', t.verification_status, 'reason', t.status_reason,
        'max_students', t.max_students, 'students', private.active_student_count(t.user_id),
        'availability', to_jsonb(t.availability), 'joined', p.created_at,
        'subjects', (select coalesce(jsonb_agg(jsonb_build_object('id', sub.id, 'name', sub.name, 'levels', to_jsonb(ts.teach_levels)) order by sub.name), '[]'::jsonb)
          from public.tutor_subjects ts join public.subjects sub on sub.id = ts.subject_id where ts.tutor_id = t.user_id)
      ) order by p.full_name, t.user_id), '[]'::jsonb)
      from public.tutor_profiles t join public.profiles p on p.id = t.user_id
      where t.status <> 'removed' and p.role = 'tutor'),
    'pairs', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'tutor_id', t.tutor_id, 'tutor_name', tp.full_name, 'student_id', t.student_id, 'student_name', st.first_name,
        'family_id', t.family_id, 'subject', sub.name, 'started', t.started_at,
        'next_lesson', (select min(x.start_at) from public.sessions x where x.tutor_id = t.tutor_id and x.student_id = t.student_id and x.status = 'scheduled' and x.end_at > now()),
        'lessons', (select count(*) from public.sessions x where x.tutor_id = t.tutor_id and x.student_id = t.student_id and x.status in ('completed', 'confirmed', 'verified'))
      ) order by t.started_at desc, t.id), '[]'::jsonb)
      from public.teacherships t join public.profiles tp on tp.id = t.tutor_id join public.students st on st.id = t.student_id
      join public.subjects sub on sub.id = t.subject_id where t.status = 'active'));
end $$;

create function public.admin_match(p_student uuid, p_tutor uuid, p_subject uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_student public.students;
  v_family public.profiles;
  t public.tutor_profiles;
  v_tutor public.profiles;
  v_subject public.subjects;
  v_id uuid;
  v_thread uuid;
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  -- Locks the tutor, like booking does, so two matches can't take the same last spot.
  select * into t from public.tutor_profiles where user_id = p_tutor for update;
  if not found then raise exception 'Tutor not found.' using hint = 'NOT_FOUND'; end if;
  select * into v_tutor from public.profiles where id = p_tutor;
  select * into v_student from public.students where id = p_student and is_active for share;
  if not found then raise exception 'Student not found.' using hint = 'NOT_FOUND'; end if;
  select * into v_family from public.profiles where id = v_student.family_id;
  select * into v_subject from public.subjects where id = p_subject;
  if t.status <> 'active' then
    raise exception '% isn''t approved yet, so they can''t be matched.', v_tutor.full_name using hint = 'TUTOR_UNAVAILABLE';
  end if;
  if not private.has_consent(p_student) then
    raise exception '%''s parent hasn''t approved lessons yet.', v_student.first_name using hint = 'CONSENT_REQUIRED';
  end if;
  if not exists (select 1 from public.student_subjects where student_id = p_student and subject_id = p_subject)
     or not private.tutor_can_teach(p_tutor, p_subject) then
    raise exception 'They need to share the same instrument.' using hint = 'SUBJECT_MISMATCH';
  end if;
  if private.has_teachership(p_tutor, p_student) then
    raise exception '% and % are already matched.', v_student.first_name, v_tutor.full_name using hint = 'DUPLICATE';
  end if;
  if not t.accepting_students then
    raise exception '% has turned off new students. Message them first.', v_tutor.full_name using hint = 'TUTOR_NOT_ACCEPTING';
  end if;
  if private.active_student_count(p_tutor) >= t.max_students then
    raise exception '% is full (% of % students).', v_tutor.full_name, private.active_student_count(p_tutor), t.max_students using hint = 'TUTOR_FULL';
  end if;

  insert into public.teacherships (tutor_id, student_id, family_id, subject_id)
  values (p_tutor, p_student, v_student.family_id, p_subject) returning id into v_id;
  delete from public.instrument_waitlist where student_id = p_student and subject_id = p_subject;
  v_thread := private.ensure_thread(p_tutor, p_student, v_student.family_id);
  perform private.system_message(p_tutor, p_student, v_student.family_id,
    format('The program team matched %s with %s for %s. Say hello here, then book a first lesson.',
      v_student.first_name, private.short_name(v_tutor.full_name), v_subject.name), null);

  perform private.enqueue_email(v_tutor.email, v_tutor.full_name, 'match_made', jsonb_build_object(
    'recipient_first', private.first_name(v_tutor.full_name), 'role', 'tutor', 'student_name', v_student.first_name,
    'other_name', v_student.first_name, 'subject', v_subject.name, 'thread_id', v_thread, 'student_id', p_student), 'match_made:tutor:' || v_id);
  perform private.enqueue_email(v_family.email, v_family.full_name, 'match_made', jsonb_build_object(
    'recipient_first', private.first_name(v_family.full_name), 'role', 'family', 'student_name', v_student.first_name,
    'other_name', private.short_name(v_tutor.full_name), 'subject', v_subject.name, 'thread_id', v_thread, 'tutor_id', p_tutor,
    'student_id', p_student, 'subject_id', p_subject), 'match_made:family:' || v_id);
  perform private.guardian_fyi(p_student, 'match_made', jsonb_build_object('role', 'guardian', 'student_name', v_student.first_name,
    'other_name', private.short_name(v_tutor.full_name), 'subject', v_subject.name), 'match_made:' || v_id);
  perform private.audit('match.made', 'student', p_student::text, jsonb_build_object('tutor', p_tutor, 'subject', v_subject.name));
  return v_id;
end $$;

-- Ends a pair and cancels what's booked. Returns how many lessons were cancelled.
create function public.admin_unmatch(p_id uuid, p_reason text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  t public.teacherships;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_tutor public.profiles;
  v_family public.profiles;
  v_student public.students;
  r record;
  v_n int := 0;
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  if v_reason is null then raise exception 'Please record a reason.' using hint = 'REASON_REQUIRED'; end if;
  select * into t from public.teacherships where id = p_id for update;
  if not found then raise exception 'Match not found.' using hint = 'NOT_FOUND'; end if;
  if t.status <> 'active' then raise exception 'This match has already ended.' using hint = 'ENDED'; end if;
  for r in
    select * from public.sessions
    where tutor_id = t.tutor_id and student_id = t.student_id and status in ('pending', 'scheduled') and start_at > now()
    order by start_at for update
  loop
    update public.sessions set status = 'cancelled', cancelled_by = auth.uid(), cancel_reason = 'The program team ended this match' where id = r.id;
    perform private.log_event(r.id, r.status, 'cancelled', r.start_at, 'The program team ended this match');
    v_n := v_n + 1;
  end loop;
  -- The reason is for the program's records. It isn't sent to either side.
  update public.teacherships set status = 'ended', ended_at = now(), ended_by = auth.uid(), end_reason = left(v_reason, 300) where id = t.id;

  select * into v_tutor from public.profiles where id = t.tutor_id;
  select * into v_family from public.profiles where id = t.family_id;
  select * into v_student from public.students where id = t.student_id;
  perform private.system_message(t.tutor_id, t.student_id, t.family_id,
    'The program team ended this match' || case when v_n > 0 then format(' and cancelled %s upcoming lesson%s', v_n, case when v_n = 1 then '' else 's' end) else '' end || '.', null);
  perform private.enqueue_email(v_tutor.email, v_tutor.full_name, 'teachership_ended', jsonb_build_object(
    'recipient_first', private.first_name(v_tutor.full_name), 'role', 'tutor', 'by', 'program', 'other_name', v_student.first_name,
    'student_name', v_student.first_name, 'cancelled', v_n), 'teachership_ended:tutor:' || t.id);
  perform private.enqueue_email(v_family.email, v_family.full_name, 'teachership_ended', jsonb_build_object(
    'recipient_first', private.first_name(v_family.full_name), 'role', 'family', 'by', 'program', 'other_name', private.short_name(v_tutor.full_name),
    'student_name', v_student.first_name, 'cancelled', v_n), 'teachership_ended:family:' || t.id);
  perform private.audit('match.ended', 'student', t.student_id::text, jsonb_build_object('tutor', t.tutor_id, 'reason', v_reason, 'cancelled', v_n));
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Approvals: chase a tutor's parent
-- ---------------------------------------------------------------------------
create function public.admin_remind_tutor_parent(p_tutor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tutor_profiles;
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  select * into t from public.tutor_profiles where user_id = p_tutor for update;
  if not found then raise exception 'Tutor not found.' using hint = 'NOT_FOUND'; end if;
  if t.status <> 'pending' or t.guardian_approved_at is not null then
    raise exception 'This tutor isn''t waiting on a parent.' using hint = 'BAD_INPUT';
  end if;
  if coalesce(btrim(t.guardian_email), '') = '' then
    raise exception 'This tutor hasn''t given a parent''s email yet.' using hint = 'BAD_INPUT';
  end if;
  if t.guardian_last_invited_at > now() - interval '1 hour' then
    raise exception 'Their parent was emailed less than an hour ago.' using hint = 'RATE_LIMIT';
  end if;
  perform private.send_tutor_guardian_link(p_tutor);
  -- Doesn't use up the tutor's own resends.
  update public.tutor_profiles set guardian_invite_count = t.guardian_invite_count where user_id = p_tutor;
  perform private.audit('tutor.parent_reminded', 'tutor', p_tutor::text, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- 4. Program messages for tutors too
--    A tutor's conversation has no student: family_id holds the tutor's account.
-- ---------------------------------------------------------------------------
alter table public.admin_communication_threads alter column student_id drop not null;
create unique index admin_communication_threads_tutor_idx on public.admin_communication_threads (family_id) where student_id is null;

-- May the program and this account write to each other in this conversation right now?
create function private.comms_open(p_student uuid, p_account uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_student is null
    then exists (select 1 from public.tutor_profiles t join public.profiles p on p.id = t.user_id
                 where t.user_id = p_account and p.role = 'tutor' and t.status <> 'removed')
    else private.comms_eligible(p_student) and exists (select 1 from public.students s where s.id = p_student and s.family_id = p_account) end
$$;
revoke execute on function private.comms_open(uuid, uuid) from public, anon, authenticated;

create or replace function public.admin_comms_threads(p_limit int default 100, p_offset int default 0)
returns table(thread_id uuid, student_id uuid, student_name text, family_name text, last_message_at timestamptz, last_body text, unread_admin boolean, total_count bigint)
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  return query select t.id,s.id,s.first_name,p.full_name,m.created_at,m.body,
    exists(select 1 from public.admin_communication_messages x where x.thread_id=t.id and x.sender_side='family' and (t.admin_read_at is null or x.created_at > t.admin_read_at)), count(*) over()
    from public.admin_communication_threads t left join public.students s on s.id=t.student_id join public.profiles p on p.id=t.family_id
    join lateral (select x.body,x.created_at from public.admin_communication_messages x where x.thread_id=t.id order by x.created_at desc,x.id desc limit 1) m on true
    order by m.created_at desc,t.id limit least(greatest(coalesce(p_limit,100),1),100) offset greatest(coalesce(p_offset,0),0);
end $$;

create or replace function public.admin_comms_thread(p_thread uuid)
returns table(thread_id uuid, student_id uuid, student_name text, family_name text, last_message_at timestamptz, last_body text, unread_admin boolean, can_reply boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  return query select t.id,s.id,s.first_name,p.full_name,m.created_at,m.body,
    exists(select 1 from public.admin_communication_messages x where x.thread_id=t.id and x.sender_side='family' and (t.admin_read_at is null or x.created_at > t.admin_read_at)),
    private.comms_open(t.student_id, t.family_id)
    from public.admin_communication_threads t left join public.students s on s.id=t.student_id join public.profiles p on p.id=t.family_id
    join lateral (select x.body,x.created_at from public.admin_communication_messages x where x.thread_id=t.id order by x.created_at desc,x.id desc limit 1) m on true
    where t.id=p_thread;
end $$;

-- One message to one conversation: saved, in their Updates, and emailed.
-- The email never holds the message, except the copy to a tutor's own parent.
create function private.comms_deliver(p_student uuid, p_account uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_thread uuid; p public.profiles; t public.tutor_profiles; v_message uuid; v_name text;
begin
  select id into v_thread from public.admin_communication_threads
    where family_id = p_account and student_id is not distinct from p_student;
  if v_thread is null then
    insert into public.admin_communication_threads (student_id, family_id) values (p_student, p_account)
      on conflict do nothing returning id into v_thread;
    if v_thread is null then
      select id into v_thread from public.admin_communication_threads
        where family_id = p_account and student_id is not distinct from p_student;
    end if;
  end if;
  insert into public.admin_communication_messages (thread_id, sender_id, sender_side, body)
    values (v_thread, auth.uid(), 'admin', p_body) returning id into v_message;
  select * into p from public.profiles where id = p_account;
  select first_name into v_name from public.students where id = p_student;
  perform private.add_update(p_account, 'message', jsonb_build_object('sender_name', 'Teach for a Cause', 'student_name', v_name, 'staff', true),
    'staff-comms:' || v_thread, false, false);
  if p.email_notifications then
    -- At most one email per conversation every 10 minutes.
    perform private.enqueue_email(p.email, p.full_name, 'staff_message', jsonb_build_object(
      'recipient_first', private.first_name(p.full_name), 'student_name', v_name, 'staff_thread_id', v_thread),
      'staff_message:' || v_thread || ':' || floor(extract(epoch from now()) / 600)::bigint);
  end if;
  if p_student is null then
    select * into t from public.tutor_profiles where user_id = p_account;
    perform private.enqueue_email(t.guardian_email, t.guardian_name, 'staff_message', jsonb_build_object(
      'recipient_first', private.first_name(t.guardian_name), 'guardian', true, 'tutor_first', private.first_name(p.full_name), 'body', p_body),
      'staff_message_copy:' || v_message);
  end if;
end $$;
revoke execute on function private.comms_deliver(uuid, uuid, text) from public, anon, authenticated;

-- p_audience: 'family' (p_id is a student), 'tutor' (p_id is a tutor), 'thread' (p_id is a conversation), 'families' or 'tutors' (everyone).
create function public.admin_message_send(p_audience text, p_id uuid, p_body text)
returns int language plpgsql security definer set search_path = '' as $$
declare v_body text := btrim(coalesce(p_body, '')); r record; n int := 0;
begin
  if not private.is_admin() or auth.uid() is null then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  if char_length(v_body) not between 1 and 800 then
    raise exception 'Write a message of up to 800 characters.' using hint = 'BAD_INPUT'; end if;
  if coalesce(p_audience, '') not in ('family', 'tutor', 'thread', 'families', 'tutors')
     or (p_audience in ('families', 'tutors')) <> (p_id is null) then
    raise exception 'Choose who to message.' using hint = 'BAD_INPUT'; end if;
  perform pg_advisory_xact_lock(hashtextextended('comms:' || auth.uid()::text, 0));
  if (select count(*) from public.audit_log where actor_id = auth.uid() and action = 'comms.admin_send' and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Please wait before sending more messages.' using hint = 'RATE_LIMIT'; end if;
  for r in
    select s.id as student, s.family_id as account from public.students s
      where (p_audience = 'families' or (p_audience = 'family' and s.id = p_id)) and private.comms_open(s.id, s.family_id)
    union all
    select null, t.user_id from public.tutor_profiles t
      where (p_audience = 'tutors' or (p_audience = 'tutor' and t.user_id = p_id)) and private.comms_open(null, t.user_id)
    union all
    select t.student_id, t.family_id from public.admin_communication_threads t
      where p_audience = 'thread' and t.id = p_id and private.comms_open(t.student_id, t.family_id)
  loop
    perform private.comms_deliver(r.student, r.account, v_body);
    n := n + 1;
  end loop;
  if n = 0 and p_id is not null then
    raise exception 'This person can''t be messaged right now. A parent may still need to approve.' using hint = 'NOT_FOUND'; end if;
  perform private.audit('comms.admin_send', 'communication', coalesce(p_id::text, p_audience), jsonb_build_object('recipients', n));
  return n;
end $$;

create or replace function public.family_comms_threads()
returns table(thread_id uuid, student_name text, last_message_at timestamptz, last_body text, unread boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in required.' using hint = 'FORBIDDEN'; end if;
  return query select t.id,s.first_name,m.created_at,m.body,
    exists(select 1 from public.admin_communication_messages x where x.thread_id=t.id and x.sender_side='admin' and (t.family_read_at is null or x.created_at > t.family_read_at))
    from public.admin_communication_threads t left join public.students s on s.id=t.student_id
    join lateral (select x.body,x.created_at from public.admin_communication_messages x where x.thread_id=t.id order by x.created_at desc,x.id desc limit 1) m on true
    where t.family_id=auth.uid() and private.comms_open(t.student_id, t.family_id)
    order by m.created_at desc,t.id;
end $$;

create or replace function public.family_comms_messages(p_thread uuid)
returns table(id uuid, sender_name text, sender_side text, body text, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.admin_communication_threads t where t.id=p_thread and t.family_id=auth.uid() and private.comms_open(t.student_id, t.family_id)) then
    raise exception 'Conversation not found.' using hint = 'NOT_FOUND'; end if;
  return query select m.id, case when m.sender_side='admin' then 'Teach for a Cause' else coalesce(p.full_name,'Family') end,m.sender_side,m.body,m.created_at
    from public.admin_communication_messages m left join public.profiles p on p.id=m.sender_id where m.thread_id=p_thread order by m.created_at,m.id;
end $$;

create or replace function public.family_comms_send(p_thread uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_body text := btrim(coalesce(p_body,'')); v_id uuid; v_violation text; v_tutor boolean;
begin
  select t.student_id is null into v_tutor from public.admin_communication_threads t
    where t.id=p_thread and t.family_id=auth.uid() and private.comms_open(t.student_id, t.family_id);
  if not found then raise exception 'Conversation not found.' using hint = 'NOT_FOUND'; end if;
  if char_length(v_body) not between 1 and 800 then raise exception 'Messages must be between 1 and 800 characters.' using hint = 'BAD_INPUT'; end if;
  perform pg_advisory_xact_lock(hashtextextended('comms:' || auth.uid()::text,0));
  if (select count(*) from public.audit_log where actor_id=auth.uid() and action in ('comms.family_send','comms.family_block') and created_at > now()-interval '10 minutes') >= 20 then
    raise exception 'Please wait before sending more messages.' using hint = 'RATE_LIMIT'; end if;
  -- Same database gate as tutor conversations. Blocked content is not delivered;
  -- audit metadata records the attempt without retaining its sensitive text.
  v_violation := private.message_violation(v_body, case when v_tutor then 'tutor' else 'family' end);
  if v_violation is not null then
    perform private.audit('comms.family_block','communication',p_thread::text,jsonb_build_object('reason',v_violation));
    return null;
  end if;
  insert into public.admin_communication_messages(thread_id,sender_id,sender_side,body) values(p_thread,auth.uid(),'family',v_body) returning id into v_id;
  perform private.read_update_group(auth.uid(), 'staff-comms:' || p_thread);
  perform private.audit('comms.family_send','communication',p_thread::text,jsonb_build_object('message_id',v_id));
  return v_id;
end $$;

create or replace function public.family_comms_mark_read(p_thread uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.admin_communication_threads t set family_read_at=clock_timestamp()
    where t.id=p_thread and t.family_id=auth.uid() and private.comms_open(t.student_id, t.family_id);
  if found then perform private.read_update_group(auth.uid(), 'staff-comms:' || p_thread); end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Access: signed-in people only; each function checks for an admin itself.
-- ---------------------------------------------------------------------------
revoke all on function public.admin_match_board(), public.admin_match(uuid, uuid, uuid), public.admin_unmatch(uuid, text),
  public.admin_remind_tutor_parent(uuid), public.admin_message_send(text, uuid, text) from public, anon;
grant execute on function public.admin_match_board(), public.admin_match(uuid, uuid, uuid), public.admin_unmatch(uuid, text),
  public.admin_remind_tutor_parent(uuid), public.admin_message_send(text, uuid, text) to authenticated;
