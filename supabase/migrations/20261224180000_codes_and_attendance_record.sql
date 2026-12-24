-- ===========================================================================
-- 1. Codes: never say "we sent you a code" when none works
-- 2. Every lesson keeps a record of who opened it and when, and whoever
--    certifies hours can see it. No audio or video: lessons are never recorded
--    (Terms, Privacy Policy, Parent Consent).
-- ===========================================================================

-- The one-minute wait only makes sense while the code it protects still works. It used to count every kind of
-- code, so signing in within a minute of signing up (or of using or locking a code) showed "enter the code we
-- sent you" with nothing in the inbox. The caps on guessing are unchanged: 5 sends an hour per address, 5 tries per code.
select private.patch_function('public.issue_email_code(text,text,text,text,integer)'::regprocedure,
$o$  if exists (select 1 from public.email_code_sends where email = v_email and created_at > now() - interval '60 seconds') then$o$,
$n$  if exists (select 1 from public.email_code_sends where email = v_email and created_at > now() - interval '60 seconds')
     and exists (select 1 from public.email_codes where email = v_email and purpose = p_purpose
                 and created_at > now() - interval '60 seconds' and expires_at > now()) then$n$);

-- ---------------------------------------------------------------------------
-- Who opened the lesson (join_lesson() has always saved it; nobody could see it)
-- ---------------------------------------------------------------------------
-- For the two sides of one lesson. Until both have answered, each sees only its own side, and in a dispute it
-- stays that way: nobody's answer is coached, and a student isn't argued with.
create function public.lesson_attendance(p_session uuid)
returns table (tutor_joined_at timestamptz, family_joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select case when s.tutor_id = (select auth.uid()) or s.status in ('confirmed', 'verified', 'rejected') then s.tutor_join_ack_at end,
         case when s.family_id = (select auth.uid()) or s.status in ('confirmed', 'verified', 'rejected') then s.family_join_ack_at end
  from public.sessions s
  where s.id = p_session and (s.tutor_id = (select auth.uid()) or s.family_id = (select auth.uid()))
$$;

drop function public.review_queue(date);
create function public.review_queue(p_week_start date)
returns table (
  session_id uuid, status public.session_status, start_at timestamptz, duration_minutes smallint, subject_name text,
  tutor_id uuid, tutor_name text, tutor_school text, tutor_grade smallint, student_name text,
  tutor_logged_at timestamptz, tutor_log_note text, family_responded_at timestamptz, family_response_note text,
  verified_at timestamptz, verifier_name text, review_note text, tutor_joined_at timestamptz, family_joined_at timestamptz
) language sql stable security definer set search_path = '' as $$
  select s.id, s.status, s.start_at, s.duration_minutes, sub.name, s.tutor_id, tp.full_name, t.school, t.grade,
         st.first_name, s.tutor_logged_at, s.tutor_log_note, s.family_responded_at, s.family_response_note,
         s.verified_at, vp.full_name, s.review_note, s.tutor_join_ack_at, s.family_join_ack_at
  from public.sessions s
  join public.subjects sub on sub.id = s.subject_id
  join public.profiles tp on tp.id = s.tutor_id
  join public.tutor_profiles t on t.user_id = s.tutor_id
  join public.students st on st.id = s.student_id
  left join public.profiles vp on vp.id = s.verified_by
  where private.is_reviewer()
    and s.status in ('completed', 'confirmed', 'verified', 'rejected', 'disputed')
    and s.start_at >= (p_week_start::timestamp at time zone 'America/New_York')
    and s.start_at < ((p_week_start + 7)::timestamp at time zone 'America/New_York')
  order by tp.full_name, s.start_at
$$;

drop function public.admin_list_sessions(text, int);
create function public.admin_list_sessions(p_status text default null, p_limit int default 200)
returns table (
  id uuid, status public.session_status, start_at timestamptz, duration_minutes smallint, subject_name text,
  tutor_id uuid, tutor_name text, student_name text, family_name text, family_email text,
  cancel_reason text, family_response_note text, review_note text, created_at timestamptz,
  tutor_joined_at timestamptz, family_joined_at timestamptz
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  return query
  select s.id, s.status, s.start_at, s.duration_minutes, sub.name, s.tutor_id, tp.full_name, st.first_name,
         fp.full_name, fp.email, s.cancel_reason, s.family_response_note, s.review_note, s.created_at,
         s.tutor_join_ack_at, s.family_join_ack_at
  from public.sessions s
  join public.subjects sub on sub.id = s.subject_id
  join public.profiles tp on tp.id = s.tutor_id
  join public.students st on st.id = s.student_id
  join public.profiles fp on fp.id = s.family_id
  where p_status is null or s.status::text = p_status
  order by s.start_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end $$;

revoke execute on function public.lesson_attendance(uuid), public.review_queue(date), public.admin_list_sessions(text, int) from public, anon;
grant execute on function public.lesson_attendance(uuid), public.review_queue(date), public.admin_list_sessions(text, int) to authenticated, service_role;

-- /api/health: this deploy needs these functions, so say when they're here.
create or replace function public.health_check()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'schema', '20261224180000',
    'practice', to_regclass('public.practice_checks') is not null,
    'easy_signup', to_regprocedure('public.guardian_approve(text,text,text)') is not null,
    'attendance_record', to_regprocedure('public.lesson_attendance(uuid)') is not null)
$$;
