-- ===========================================================================
-- 1. The tutor logs a lesson: the student (or parent) is emailed a link to
--    confirm it, with one reminder a day later. Since October they were only
--    asked on the site, so hours waited for as long as they stayed away.
-- 2. A message about booking or changing a lesson is emailed within minutes,
--    not after hours. Anything else unread waits 1 hour instead of 6.
--
-- Sends more emails to real people. Apply after the site is deployed: the
-- earlier template would call a message about booking "a lesson coming up soon".
-- ===========================================================================

-- ---- 1. "Did the lesson happen?" ----
-- Not when the family already answered: then there's nothing left to ask.
select private.patch_function('public.log_session(uuid,boolean,text,text,boolean)'::regprocedure,
$o$  select * into v_tprof from public.profiles where id = s.tutor_id;
$o$,
$n$  select * into v_tprof from public.profiles where id = s.tutor_id;
  if v_to = 'completed' then
    perform private.ask_to_confirm(s.id, 'session_confirm_request', v_practice);
  end if;
$n$);

create or replace function private.ask_to_confirm(p_session uuid, p_template text, p_practice text default null)
returns void language sql security definer set search_path = '' as $$
  select private.enqueue_email(fp.email, fp.full_name, p_template, jsonb_build_object(
      'recipient_first', private.first_name(fp.full_name), 'student_name', st.first_name,
      'self', fp.account_kind = 'student', 'other_name', private.short_name(tp.full_name), 'subject', sub.name,
      'when', private.fmt_when(s.start_at), 'practice', p_practice, 'session_id', s.id),
    p_template || ':' || s.id)
  from public.sessions s
  join public.students st on st.id = s.student_id
  join public.subjects sub on sub.id = s.subject_id
  join public.profiles fp on fp.id = s.family_id
  join public.profiles tp on tp.id = s.tutor_id
  where s.id = p_session and s.status = 'completed' and s.family_attendance is null
$$;
revoke execute on function private.ask_to_confirm(uuid, text, text) from public, anon, authenticated;

-- One reminder, a day after the tutor logged it.
do $$
declare
  def text := pg_get_functiondef('private.run_maintenance()'::regprocedure);
  a int := position('  for r in
    select s.id, s.start_at, st.first_name, sub.name as subject_name, fp.email, fp.full_name, tp.full_name as tutor_full' in def);
  z int := position('  perform private.run_student_consent_maintenance();' in def);
begin
  if a = 0 or z < a then raise exception 'run_maintenance: the confirmation reminder was not found'; end if;
  execute left(def, a - 1) || '  perform private.ask_to_confirm(s.id, ''confirm_reminder'') from public.sessions s
  where s.status = ''completed'' and s.family_attendance is null
    and s.tutor_logged_at < now() - interval ''24 hours'' and s.tutor_logged_at > now() - interval ''30 days'';

' || substr(def, z);
end $$;

-- Answering anywhere (email link, site) stops the question in Updates.
select private.patch_function('private.apply_attendance(uuid,boolean,text,boolean,text)'::regprocedure,
$o$  perform private.audit('lesson.attendance', 'sessions', s.id::text, jsonb_build_object($o$,
$n$  perform private.read_update_group(s.family_id, 'confirm:' || s.id);
  perform private.audit('lesson.attendance', 'sessions', s.id::text, jsonb_build_object($n$);

-- ---- 2. Messages about booking ----
-- Do they have a lesson in the next 24 hours? Only that is worth an email at night.
create or replace function private.thread_lesson_soon(p_thread uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.threads th
    join public.sessions s on s.tutor_id = th.tutor_id and s.student_id = th.student_id
    where th.id = p_thread and s.status = 'scheduled'
      and s.start_at > now() - interval '15 minutes' and s.start_at < now() + interval '24 hours')
$$;
revoke execute on function private.thread_lesson_soon(uuid) from public, anon, authenticated;

-- Asking for, offering or changing a time. "Bring your book" is not about booking.
create or replace function private.message_is_booking(p_body text, p_template text)
returns boolean language sql immutable set search_path = '' as $$
  select case when p_template is not null
    then p_template in ('family_suggest_time', 'family_reschedule', 'tutor_reschedule', 'both_other_time')
    else translate(lower(coalesce(p_body, '')), '’', '''') ~ $re$\m(book(ed|ing)|to book|book (a|an|the|our|another|next|it|you|me|for) (lesson|session|time|slot|spot|day)|schedul\w*|reschedul\w*|cancel\w*|postpon\w*|(first|another|move (the|our|my)) (lesson|session)|(what|which|another|different|new) times?|(time|day)s? (that )?works?|works? (better )?for (you|me|us)|(are|when are|if) you('re)? (free|available)|i'?m (not )?(free|available)|availability|can'?t make|cannot make|won'?t make|how about|(mon|tues|wednes|thurs|fri|satur|sun)days? (at|works?|instead)|\d{1,2}(:\d\d)? ?(am|pm))\M$re$
  end
$$;
revoke execute on function private.message_is_booking(text, text) from public, anon, authenticated;

select private.patch_function('private.message_is_urgent(uuid,text,text)'::regprocedure,
$o$  select exists ($o$,
$n$  select private.message_is_booking(p_body, p_template) or exists ($n$);

alter table public.update_email_log drop constraint update_email_log_reason_check;
alter table public.update_email_log add constraint update_email_log_reason_check
  check (reason in ('urgent', 'booking', 'pile_up', 'waiting'));

do $$
declare f regprocedure := 'private.run_update_emails(boolean)'::regprocedure;
begin
  perform private.patch_function(f, $o$      bool_or(u.pending_since <= now() - interval '6 hours') as waiting_due,$o$,
$n$      bool_or(u.urgent and private.thread_lesson_soon((u.payload ->> 'thread_id')::uuid)) as lesson_soon,
      bool_or(u.pending_since <= now() - interval '1 hour') as waiting_due,$n$);
  perform private.patch_function(f, $o$      when r.urgent_due then 'urgent'
$o$, $n$      when r.urgent_due and r.lesson_soon then 'urgent'
      when r.urgent_due and not v_quiet then 'booking'
$n$);
  -- The conversation the email is about comes first.
  perform private.patch_function(f, $o$order by u.count desc, u.updated_at desc)$o$, $n$order by u.urgent desc, u.count desc, u.updated_at desc)$n$);
  perform private.patch_function(f, $o$      'urgent', v_reason = 'urgent',$o$, $n$      'urgent', v_reason = 'urgent', 'booking', v_reason = 'booking',$n$);
end $$;
