-- 1. Hours count as soon as the student confirms the lesson (app_settings.auto_verify_hours, on for now).
-- 2. Nothing booked three days after a lesson: the family (and a student's own parent) is emailed.
-- 3. A student who has a tutor isn't offered to other tutors. The program team can still add a second one.
-- Order: merge and deploy first. The reminder's email template is new in that release.

-- ---- 1. Hours verified automatically ----

alter table public.app_settings add column auto_verify_hours boolean not null default true;
comment on column public.app_settings.auto_verify_hours is
  'On: a lesson the student confirms is verified straight away, marked automatic. Off: it waits for a reviewer or admin.';

-- Kept apart from verified_by, so a record never says a person or partner checked hours that nobody did.
alter table public.sessions add column verified_auto boolean not null default false;

create or replace function private.auto_verify_hours()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select auto_verify_hours from public.app_settings), false)
$$;

-- Runs right after a lesson is confirmed. A reviewer can still sign it off or reject it later.
create or replace function private.auto_verify(p_session uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.sessions;
begin
  if not private.auto_verify_hours() then return; end if;
  update public.sessions set status = 'verified', verified_at = now(), verified_by = null, verified_auto = true
  where id = p_session and status = 'confirmed' returning * into s;
  if not found then return; end if;
  -- No actor: the program did this, not whoever tapped "yes".
  insert into public.session_events (session_id, actor_id, from_status, to_status, start_at, note)
  values (s.id, null, 'confirmed', 'verified', s.start_at, 'Verified automatically when the student confirmed');
end $$;

-- The student answers after the tutor logged it.
select private.patch_function('private.apply_attendance(uuid, boolean, text, boolean, text)',
  $o$  if not p_present then perform private.alert_attendance_dispute(s.id, v_note); end if;
  return v_to;$o$,
  $n$  if p_present then perform private.auto_verify(s.id);
  else perform private.alert_attendance_dispute(s.id, v_note); end if;
  -- The answer that was recorded: "confirmed", whether or not the hours were then verified automatically.
  return v_to;$n$);

-- The tutor logs it after the student answered.
select private.patch_function('public.log_session(uuid, boolean, text, text, boolean)',
  $o$    if v_to = 'disputed' then perform private.alert_attendance_dispute(s.id, s.family_response_note); end if;$o$,
  $n$    if v_to = 'disputed' then perform private.alert_attendance_dispute(s.id, s.family_response_note);
    else perform private.auto_verify(s.id); end if;$n$);

-- An admin rules that a disputed lesson happened.
select private.patch_function('public.resolve_dispute(uuid, boolean, text)',
  $o$  perform private.audit('session.resolve_dispute'$o$,
  $n$  if p_happened then perform private.auto_verify(s.id); end if;
  perform private.audit('session.resolve_dispute'$n$);

-- Reviewers and admins can also sign off, or reject, hours that were verified automatically.
create or replace function public.review_sessions(p_session_ids uuid[], p_approve boolean, p_note text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare
  n int;
  v_rows jsonb;
  r record;
  v_to public.session_status := case when p_approve then 'verified'::public.session_status else 'rejected'::public.session_status end;
  v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
begin
  if not private.is_reviewer() then raise exception 'Reviewers only.' using hint = 'FORBIDDEN'; end if;
  if p_session_ids is null or cardinality(p_session_ids) = 0 then return 0; end if;
  if not p_approve and v_note is null then
    raise exception 'Please add a short reason when rejecting hours.' using hint = 'REASON_REQUIRED';
  end if;

  with was as (
    select id, status from public.sessions
    where id = any (p_session_ids) and (status = 'confirmed' or (status = 'verified' and verified_auto))
    for update
  ), u as (
    update public.sessions s set status = v_to, verified_at = now(), verified_by = auth.uid(), verified_auto = false, review_note = v_note
    from was where s.id = was.id
    returning s.id, s.tutor_id, s.duration_minutes, s.start_at, was.status as from_status
  ), e as (
    insert into public.session_events (session_id, actor_id, from_status, to_status, start_at, note)
    select id, auth.uid(), from_status, v_to, start_at, v_note from u
  )
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('id', id, 'tutor_id', tutor_id, 'minutes', duration_minutes, 'counted', from_status = 'verified')), '[]'::jsonb)
  into n, v_rows
  from u;

  for r in
    select (x ->> 'tutor_id')::uuid as tutor_id, sum((x ->> 'minutes')::int)::int as minutes, count(*)::int as lessons,
           md5(string_agg(x ->> 'id', ',' order by x ->> 'id')) as batch
    from jsonb_array_elements(v_rows) x
    -- Signing off hours the tutor already has isn't news to them.
    where not (p_approve and (x ->> 'counted')::boolean)
    group by 1
  loop
    perform private.enqueue_email(p.email, p.full_name,
      case when p_approve then 'hours_verified' else 'hours_rejected' end,
      jsonb_build_object('recipient_first', private.first_name(p.full_name), 'minutes', r.minutes,
                         'lessons', r.lessons, 'note', v_note),
      'hours_review:' || r.tutor_id || ':' || r.batch)
    from public.profiles p where p.id = r.tutor_id;
  end loop;
  perform private.audit(case when p_approve then 'hours.verify' else 'hours.reject' end, 'sessions',
                        null, jsonb_build_object('count', n, 'ids', to_jsonb(p_session_ids)));
  return n;
end $$;

-- Who verified it, said plainly wherever hours are shown.
select private.patch_function('public.my_sessions(text, integer, integer)',
  $o$coalesce(org.short_name, org.name, case when f.verified_at is not null then 'Program admin' end)$o$,
  $n$case when f.verified_auto then 'Automatic' else coalesce(org.short_name, org.name, case when f.verified_at is not null then 'Program admin' end) end$n$);
select private.patch_function('public.hours_certificate(text)',
  $o$jsonb_agg(distinct coalesce(org.name, 'Program admin'))$o$,
  $n$jsonb_agg(distinct case when x.verified_auto then 'Automatic' else coalesce(org.name, 'Program admin') end)$n$);
select private.patch_function('public.review_queue(date)',
  $o$s.verified_at, vp.full_name, s.review_note$o$,
  $n$s.verified_at, case when s.verified_auto then 'Automatic' else vp.full_name end, s.review_note$n$);
-- 45 minutes is 0.75 hours, here like everywhere else (it was rounded to 0.8).
select private.patch_function('public.get_public_config()',
  $o$round(coalesce(sum(duration_minutes), 0) / 60.0, 1)$o$, $n$round(coalesce(sum(duration_minutes), 0) / 60.0, 2)$n$);
-- The tutor's Update says whether the hours already count.
select private.patch_function('private.session_status_updates()',
  $o$        'when', private.fmt_when(new.start_at),$o$,
  $n$        'when', private.fmt_when(new.start_at),
        'minutes', new.duration_minutes, 'verified', new.status = 'confirmed' and private.auto_verify_hours(),$n$);

-- Lessons students confirmed before this. Only when it's on, and each with its own event.
do $$
begin
  perform private.auto_verify(id) from public.sessions where status = 'confirmed';
end $$;

-- ---- 2. "Book the next one" three days after a lesson ----

-- One email per lesson, never one per day: the next goes out only after another lesson happens.
create or replace function private.send_rebook_reminders(p_now timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_payload jsonb;
begin
  -- 9 AM to 9 PM Eastern.
  if extract(hour from p_now at time zone 'America/New_York') not between 9 and 20 then return; end if;
  for r in
    select l.id as session_id, l.done, t.tutor_id, t.student_id, t.subject_id, sub.name as subject_name, st.first_name as student_first,
           tp.full_name as tutor_full, fp.id as family_id, fp.email, fp.full_name, fp.email_notifications, fp.account_kind = 'student' as self
    from public.teacherships t
    join public.tutor_profiles tpr on tpr.user_id = t.tutor_id and tpr.status = 'active' and tpr.meet_url is not null
    join public.profiles tp on tp.id = t.tutor_id
    join public.profiles fp on fp.id = t.family_id
    join public.students st on st.id = t.student_id and st.is_active
    join public.subjects sub on sub.id = t.subject_id
    -- The last lesson that really happened: logged, or the student said so. A disputed one doesn't count.
    join lateral (
      select x.id, x.end_at, count(*) over ()::int as done from public.sessions x
      where x.tutor_id = t.tutor_id and x.student_id = t.student_id and x.end_at <= p_now
        and (x.status in ('completed', 'confirmed', 'verified') or (x.status = 'scheduled' and x.family_attendance = 'present'))
      order by x.end_at desc limit 1) l on true
    where t.status = 'active' and private.has_consent(t.student_id)
      -- Not for lessons long ago: turning this on, or a tutor coming back, never sends old news.
      and l.end_at <= p_now - interval '3 days' and l.end_at > p_now - interval '10 days'
      -- Anything booked or waiting for an answer, with any tutor, means they're already on it.
      and not exists (select 1 from public.sessions x where x.student_id = t.student_id
                      and x.status in ('pending', 'scheduled') and x.end_at > p_now)
  loop
    v_payload := jsonb_build_object('session_id', r.session_id, 'lessons', r.done, 'student_name', r.student_first,
      'other_name', private.short_name(r.tutor_full), 'subject', r.subject_name, 'self', r.self,
      'tutor_id', r.tutor_id, 'student_id', r.student_id, 'subject_id', r.subject_id);
    if r.email_notifications then
      perform private.enqueue_email(r.email, r.full_name, 'rebook_reminder',
        v_payload || jsonb_build_object('recipient_first', private.first_name(r.full_name)), 'rebook:' || r.session_id);
    elsif not exists (select 1 from public.updates u where u.user_id = r.family_id and u.kind = 'rebook_reminder'
                      and u.payload ->> 'session_id' = r.session_id::text) then
      -- They turned emails off, so it's only on the site.
      perform private.add_update(r.family_id, 'rebook_reminder', v_payload, 'rebook:' || r.tutor_id || ':' || r.student_id);
    end if;
    -- A student with their own account: their parent is emailed too.
    perform private.guardian_fyi(r.student_id, 'rebook_reminder', v_payload, 'rebook:' || r.session_id);
  end loop;
end $$;

select private.patch_function('private.run_maintenance()',
  $o$  perform private.send_approval_nudges();$o$,
  $n$  perform private.send_approval_nudges();
  perform private.send_rebook_reminders();$n$);
select private.patch_function('private.outbox_to_updates()',
  $o$'match_made', 'tutor_request'$o$, $n$'match_made', 'tutor_request', 'rebook_reminder'$n$);
select private.patch_function('private.outbox_to_updates()',
  $o$      when new.template = 'tutor_offer' and$o$,
  $n$      when new.template = 'rebook_reminder' then 'rebook:' || (p ->> 'tutor_id') || ':' || (p ->> 'student_id')
      when new.template = 'tutor_offer' and$n$);
select private.patch_function('private.update_area(text)',
  $o$'lesson_disputed', 'teachership_ended')$o$, $n$'lesson_disputed', 'teachership_ended', 'rebook_reminder')$n$);

-- ---- 3. One tutor, unless the program team adds another ----

create or replace function private.has_other_tutor(p_student uuid, p_tutor uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teacherships where student_id = p_student and tutor_id <> p_tutor and status = 'active')
$$;

select private.patch_function('public.list_students_for_tutor(uuid[], text, integer, integer, uuid)',
  $o$or private.has_teachership(me.user_id, s.id))$o$,
  $n$or private.has_teachership(me.user_id, s.id))
    and (private.has_teachership(me.user_id, s.id) or not private.has_other_tutor(s.id, me.user_id))$n$);
-- "Has a tutor" means a tutor now, not anyone who taught them in the last weeks.
select private.patch_function('public.list_students_for_tutor(uuid[], text, integer, integer, uuid)',
  $o$    (select count(distinct x.tutor_id)::int from public.sessions x where x.student_id = s.id
       and x.status in ('pending', 'scheduled', 'completed', 'confirmed', 'verified') and x.start_at > now() - interval '45 days'),$o$,
  $n$    (select count(*)::int from public.teacherships x where x.student_id = s.id and x.status = 'active'),$n$);
select private.patch_function('public.tutor_request(uuid, uuid, text)',
  $o$  -- A family or the program ended it$o$,
  $n$  if private.has_other_tutor(p_student, v_uid) then
    raise exception '% already has a tutor. Only the program team can add another.', v_student.first_name using hint = 'HAS_TUTOR';
  end if;
  -- A family or the program ended it$n$);
-- Several tutors can ask at once. The first yes settles it.
select private.patch_function('public.answer_tutor_request(uuid, boolean)',
  $o$where id = o.student_id and is_active for share;$o$, $n$where id = o.student_id and is_active for no key update;$n$);
select private.patch_function('public.answer_tutor_request(uuid, boolean)',
  $o$  if not private.has_consent(o.student_id) then$o$,
  $n$  if private.has_other_tutor(o.student_id, o.tutor_id) then
    raise exception '% already has a tutor. Ask the program team if you''d like another one.', v_student.first_name using hint = 'HAS_TUTOR';
  end if;
  if not private.has_consent(o.student_id) then$n$);
select private.patch_function('public.my_offers()',
  $o$    and not private.has_teachership(o.tutor_id, o.student_id)$o$,
  $n$    and not private.has_teachership(o.tutor_id, o.student_id) and not private.has_other_tutor(o.student_id, o.tutor_id)$n$);

revoke execute on function private.auto_verify_hours(), private.auto_verify(uuid), private.send_rebook_reminders(timestamptz),
  private.has_other_tutor(uuid, uuid) from public, anon, authenticated;
