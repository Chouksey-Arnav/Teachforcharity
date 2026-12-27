-- ===========================================================================
-- Tutors ask for a student, the student says yes from an emailed link
--
--   * app_settings.tutor_requests (ON): an active tutor sees every student whose
--     parent approved lessons, and can ask to teach one who plays their
--     instrument. The matching algorithm (self_matching) stays off, families
--     still don't browse tutors, and the admin can still match people.
--   * tutor_request: the ask. The student's account gets an email with its own
--     signed link (src/lib/links.ts); a student's parent gets a copy.
--   * tutor_request_for_link / answer_tutor_request: what that link shows and
--     does. "Yes" makes the pair (a teachership, exactly like admin_match), so
--     both can message and book from then on. Nothing is shared before a yes.
--
-- And phone notifications that never arrived:
--   * push_devices_for_email: the server key can't read profiles in production,
--     so every notification for a real event failed silently at that lookup.
--   * The server key may run the check on push_subscriptions.endpoint, without
--     which recording "sent" was refused.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Notifications
-- ---------------------------------------------------------------------------
create function public.push_devices_for_email(p_email text)
returns table(id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = '' as $$
  select d.id, d.endpoint, d.p256dh, d.auth
  from public.push_subscriptions d join public.profiles p on p.id = d.user_id
  where p.email = lower(btrim(p_email))
$$;
revoke execute on function public.push_devices_for_email(text) from public, anon, authenticated;
grant execute on function public.push_devices_for_email(text) to service_role;
grant execute on function private.is_push_endpoint(text) to service_role;

-- ---------------------------------------------------------------------------
-- 2. The switch, and who a tutor sees
-- ---------------------------------------------------------------------------
alter table public.app_settings add column tutor_requests boolean not null default true;

create function private.tutor_requests()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select tutor_requests from public.app_settings), false)
$$;
revoke execute on function private.tutor_requests() from public, anon, authenticated;

select private.patch_function('public.get_public_config()'::regprocedure,
  $o$'self_matching', a.self_matching,$o$,
  $n$'self_matching', a.self_matching,
    'tutor_requests', a.tutor_requests,$n$);

select private.patch_function('public.list_students_for_tutor(uuid[],text,integer,integer,uuid)'::regprocedure,
  $o$((select private.self_matching()) or private.has_teachership(me.user_id, s.id))$o$,
  $n$((select private.self_matching()) or (select private.tutor_requests()) or private.has_teachership(me.user_id, s.id))$n$);

select private.patch_function('public.tutor_propose_session(uuid,uuid,timestamp with time zone,integer,text,integer,boolean)'::regprocedure,
  $o$The program team matches students with tutors. You can propose times as soon as they match you with this student.$o$,
  $n$Send this student a request first. You can propose times as soon as they say yes.$n$);

-- ---------------------------------------------------------------------------
-- 3. Asking
-- ---------------------------------------------------------------------------
alter table public.tutor_offers
  add column status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  add column answered_at timestamptz;

-- Still waiting for an answer. The emailed link lasts as long.
create function private.request_open(o public.tutor_offers)
returns boolean language sql stable set search_path = '' as $$
  select o.status = 'pending' and o.created_at > now() - interval '14 days'
$$;
revoke execute on function private.request_open(public.tutor_offers) from public, anon, authenticated;

create function public.tutor_request(p_student uuid, p_subject uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  t public.tutor_profiles;
  v_me public.profiles;
  v_student public.students;
  v_account public.profiles;
  v_subject public.subjects;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_payload jsonb;
  v_id uuid;
begin
  -- Locks the tutor, so a double tap can't ask twice.
  select * into t from public.tutor_profiles where user_id = v_uid for update;
  if not found or t.status <> 'active' then
    raise exception 'You can request students once your profile is active.' using hint = 'FORBIDDEN';
  end if;
  if not private.tutor_requests() and not private.self_matching() then
    raise exception 'The program team matches students with tutors, so requests are turned off.' using hint = 'NOT_MATCHED';
  end if;
  if not t.accepting_students then
    raise exception 'Turn on “Taking new students” on your home page first.' using hint = 'TUTOR_NOT_ACCEPTING';
  end if;
  if private.active_student_count(v_uid) >= t.max_students then
    raise exception 'You''re at your student limit. Raise it on your profile to request more students.' using hint = 'TUTOR_FULL';
  end if;
  -- And the student, so several tutors asking at once can't pass the limit below.
  select * into v_student from public.students where id = p_student and is_active for no key update;
  if not found or not private.has_consent(p_student) then raise exception 'Student not found.' using hint = 'NOT_FOUND'; end if;
  if not exists (select 1 from public.student_subjects where student_id = p_student and subject_id = p_subject)
     or not private.tutor_can_teach(v_uid, p_subject) then
    raise exception 'You can only request students who play an instrument on your profile.' using hint = 'SUBJECT_MISMATCH';
  end if;
  if v_note is not null and private.message_violation(v_note, 'tutor') is not null then
    raise exception 'Your note can''t include %.', private.message_violation(v_note, 'tutor') using hint = 'MESSAGE_BLOCKED';
  end if;
  if private.has_teachership(v_uid, p_student) then
    raise exception '% is already your student.', v_student.first_name using hint = 'DUPLICATE';
  end if;
  -- A family or the program ended it: asking again isn't the tutor's call.
  if exists (select 1 from public.teacherships x where x.tutor_id = v_uid and x.student_id = p_student and x.status <> 'active'
             and x.ended_by is distinct from v_uid) then
    raise exception 'Your lessons with % ended. Ask the program team if you''d like to start again.', v_student.first_name using hint = 'ENDED';
  end if;
  if exists (select 1 from public.tutor_offers o where o.tutor_id = v_uid and o.student_id = p_student and private.request_open(o)) then
    raise exception 'You already asked %. Give them time to answer.', v_student.first_name using hint = 'DUPLICATE';
  end if;
  if exists (select 1 from public.tutor_offers where tutor_id = v_uid and student_id = p_student and status = 'declined' and answered_at > now() - interval '90 days') then
    raise exception '% said not right now, so you can''t ask again yet.', v_student.first_name using hint = 'DECLINED';
  end if;
  if (select count(*) from public.tutor_offers where tutor_id = v_uid and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You can request up to 10 students a day.' using hint = 'RATE_LIMIT';
  end if;
  if (select count(*) from public.tutor_offers o where o.student_id = p_student and private.request_open(o)) >= 5 then
    raise exception '% already has several requests to answer. Try again in a few days.', v_student.first_name using hint = 'RATE_LIMIT';
  end if;

  select * into v_me from public.profiles where id = v_uid;
  select * into v_account from public.profiles where id = v_student.family_id;
  select * into v_subject from public.subjects where id = p_subject;
  insert into public.tutor_offers (tutor_id, student_id, subject_id, note) values (v_uid, p_student, p_subject, left(v_note, 300)) returning id into v_id;
  v_payload := jsonb_build_object('student_name', v_student.first_name, 'tutor_name', private.short_name(v_me.full_name),
    'subject', v_subject.name, 'note', left(v_note, 300));
  perform private.enqueue_email(v_account.email, v_account.full_name, 'tutor_request', v_payload || jsonb_build_object(
    'recipient_first', private.first_name(v_account.full_name), 'request_id', v_id, 'self', v_account.account_kind = 'student'), 'tutor_request:' || v_id);
  perform private.guardian_fyi(p_student, 'tutor_request', v_payload, 'tutor_request:' || v_id);
  perform private.audit('tutor.request', 'student', p_student::text, jsonb_build_object('tutor', v_uid, 'subject', v_subject.name));
  return v_id;
end $$;
revoke execute on function public.tutor_request(uuid, uuid, text) from public, anon;
grant execute on function public.tutor_request(uuid, uuid, text) to authenticated;

-- What's still waiting for an answer, for the family's Home.
create or replace function public.my_offers()
returns table(id uuid, tutor_id uuid, tutor_name text, tutor_avatar text, student_id uuid, student_name text, subject_id uuid, subject_name text, note text, created_at timestamptz, thread_id uuid)
language sql stable security definer set search_path = '' as $$
  select o.id, o.tutor_id, private.short_name(tp.full_name), tp.avatar_path, o.student_id, s.first_name,
         o.subject_id, sub.name, o.note, o.created_at,
         (select th.id from public.threads th where th.tutor_id = o.tutor_id and th.student_id = o.student_id)
  from public.tutor_offers o
  join public.students s on s.id = o.student_id
  join public.profiles tp on tp.id = o.tutor_id
  join public.tutor_profiles t on t.user_id = o.tutor_id
  join public.subjects sub on sub.id = o.subject_id
  where s.family_id = (select auth.uid()) and t.status = 'active' and private.request_open(o)
    and not private.has_teachership(o.tutor_id, o.student_id)
  order by o.created_at desc
  limit 20
$$;

-- ---------------------------------------------------------------------------
-- 4. Answering, from the link. Only the server can call these, after it has
--    checked the link's signature.
-- ---------------------------------------------------------------------------
create function public.tutor_request_for_link(p_request uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id,
    'state', case
      when private.has_teachership(o.tutor_id, o.student_id) then 'accepted'
      when o.status = 'accepted' then 'ended'
      when o.status = 'declined' then 'declined'
      when not private.request_open(o) then 'expired'
      when t.status <> 'active' or not s.is_active or not private.has_consent(s.id) then 'unavailable'
      else 'open' end,
    'student_id', s.id, 'student_name', s.first_name, 'self', f.account_kind = 'student',
    'tutor_id', o.tutor_id, 'tutor_name', private.short_name(p.full_name), 'tutor_avatar', p.avatar_path, 'tutor_grade', t.grade, 'tutor_bio', t.bio,
    'subject_id', sub.id, 'subject', sub.name, 'note', o.note,
    'years_playing', (select ts.years_playing from public.tutor_subjects ts where ts.tutor_id = o.tutor_id and ts.subject_id = o.subject_id))
  from public.tutor_offers o
  join public.students s on s.id = o.student_id
  join public.profiles f on f.id = s.family_id
  join public.tutor_profiles t on t.user_id = o.tutor_id
  join public.profiles p on p.id = o.tutor_id
  join public.subjects sub on sub.id = o.subject_id
  where o.id = p_request
$$;
revoke execute on function public.tutor_request_for_link(uuid) from public, anon, authenticated;
grant execute on function public.tutor_request_for_link(uuid) to service_role;

create function public.answer_tutor_request(p_request uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.tutor_offers;
  t public.tutor_profiles;
  v_student public.students;
  v_family public.profiles;
  v_tutor public.profiles;
  v_subject public.subjects;
  v_id uuid;
  v_thread uuid;
begin
  if p_accept is null then raise exception 'Choose yes or no.' using hint = 'BAD_INPUT'; end if;
  select * into o from public.tutor_offers where id = p_request;
  if not found then raise exception 'This request is no longer there.' using hint = 'NOT_FOUND'; end if;
  -- The tutor first, like booking and matching do, then the request.
  select * into t from public.tutor_profiles where user_id = o.tutor_id for update;
  select * into o from public.tutor_offers where id = p_request for update;
  if not found then raise exception 'This request is no longer there.' using hint = 'NOT_FOUND'; end if;
  -- Whatever the answer, "wants to teach you" stops asking for one on their Home.
  update public.updates set read_at = now() where kind = 'tutor_request' and payload ->> 'request_id' = o.id::text and read_at is null;
  -- A second tap, or the admin matched them meanwhile: nothing left to do.
  if p_accept and private.has_teachership(o.tutor_id, o.student_id) then
    update public.tutor_offers set status = 'accepted', answered_at = coalesce(answered_at, now()) where id = o.id;
    return;
  end if;
  if o.status = 'declined' and not p_accept then return; end if;
  if o.status <> 'pending' then raise exception 'This request was already answered.' using hint = 'ENDED'; end if;
  if not private.request_open(o) then raise exception 'This request has expired. The tutor can send a new one.' using hint = 'ENDED'; end if;

  if not p_accept then
    update public.tutor_offers set status = 'declined', answered_at = now() where id = o.id;
    perform private.audit('tutor.request_declined', 'student', o.student_id::text, jsonb_build_object('tutor', o.tutor_id));
    return;
  end if;

  select * into v_student from public.students where id = o.student_id and is_active for share;
  if not found or t.status <> 'active' then
    raise exception 'This tutor isn''t available right now.' using hint = 'TUTOR_UNAVAILABLE';
  end if;
  if not private.has_consent(o.student_id) then
    raise exception 'A parent needs to approve lessons first.' using hint = 'CONSENT_REQUIRED';
  end if;
  if not exists (select 1 from public.student_subjects where student_id = o.student_id and subject_id = o.subject_id)
     or not private.tutor_can_teach(o.tutor_id, o.subject_id) then
    raise exception 'You no longer share an instrument with this tutor.' using hint = 'SUBJECT_MISMATCH';
  end if;
  if private.active_student_count(o.tutor_id) >= t.max_students then
    raise exception 'This tutor just filled their last spot.' using hint = 'TUTOR_FULL';
  end if;

  update public.tutor_offers set status = 'accepted', answered_at = now() where id = o.id;
  insert into public.teacherships (tutor_id, student_id, family_id, subject_id)
    values (o.tutor_id, o.student_id, v_student.family_id, o.subject_id) returning id into v_id;
  delete from public.instrument_waitlist where student_id = o.student_id and subject_id = o.subject_id;
  select * into v_family from public.profiles where id = v_student.family_id;
  select * into v_tutor from public.profiles where id = o.tutor_id;
  select * into v_subject from public.subjects where id = o.subject_id;
  v_thread := private.ensure_thread(o.tutor_id, o.student_id, v_student.family_id);
  perform private.system_message(o.tutor_id, o.student_id, v_student.family_id,
    format('%s said yes to %s lessons with %s. Say hello here, then book a first lesson.',
      v_student.first_name, v_subject.name, private.short_name(v_tutor.full_name)), null);

  perform private.enqueue_email(v_tutor.email, v_tutor.full_name, 'match_made', jsonb_build_object(
    'recipient_first', private.first_name(v_tutor.full_name), 'role', 'tutor', 'by', 'request', 'student_name', v_student.first_name,
    'other_name', v_student.first_name, 'subject', v_subject.name, 'thread_id', v_thread, 'student_id', o.student_id), 'match_made:tutor:' || v_id);
  perform private.enqueue_email(v_family.email, v_family.full_name, 'match_made', jsonb_build_object(
    'recipient_first', private.first_name(v_family.full_name), 'role', 'family', 'by', 'request', 'student_name', v_student.first_name,
    'other_name', private.short_name(v_tutor.full_name), 'subject', v_subject.name, 'thread_id', v_thread, 'tutor_id', o.tutor_id,
    'student_id', o.student_id, 'subject_id', o.subject_id), 'match_made:family:' || v_id);
  perform private.guardian_fyi(o.student_id, 'match_made', jsonb_build_object('role', 'guardian', 'by', 'request', 'student_name', v_student.first_name,
    'other_name', private.short_name(v_tutor.full_name), 'subject', v_subject.name), 'match_made:' || v_id);
  perform private.audit('tutor.request_accepted', 'student', o.student_id::text, jsonb_build_object('tutor', o.tutor_id, 'subject', v_subject.name));
end $$;
revoke execute on function public.answer_tutor_request(uuid, boolean) from public, anon, authenticated;
grant execute on function public.answer_tutor_request(uuid, boolean) to service_role;

-- The request shows in Updates too, like every other email about your account.
select private.patch_function('private.outbox_to_updates()'::regprocedure,
  $o$'teachership_ended', 'match_made'$o$,
  $n$'teachership_ended', 'match_made', 'tutor_request'$n$);
