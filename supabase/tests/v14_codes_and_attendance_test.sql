-- v14: sign-in codes are never "sent" when none works, and whoever certifies hours sees who opened the lesson.
-- Runs as real roles, then ROLLS BACK by raising.
--   Success looks like:  ERROR: ALL V14 TESTS PASSED (rolled back): ...
create or replace function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.hint_of(p_sql text) returns text language plpgsql as $$
declare h text;
begin
  execute p_sql; return '';
exception when insufficient_privilege then return 'DENIED';
  when others then get stacked diagnostics h = pg_exception_hint; return coalesce(nullif(h, ''), sqlerrm);
end $$;

do $test$
declare
  e text := 'v14-codes@example.test'; adm uuid := gen_random_uuid(); fam uuid := gen_random_uuid(); fam2 uuid := gen_random_uuid(); tut uuid := gen_random_uuid();
  stu uuid; clar uuid; a uuid; q record; wk date; log text := ''; i int;
begin
  -- These cover the two-step review, which is what happens with automatic hours switched off (v24 covers on).
  update public.app_settings set auto_verify_hours = false;
  -- ===== 1. Codes =====
  set local role service_role;
  perform public.issue_email_code(e, 'signup', 'h1');
  -- A live code of the same kind is in the inbox: wait, and use that one.
  if pg_temp.hint_of(format('select public.issue_email_code(%L, ''signup'', ''h2'')', e)) <> 'CODE_COOLDOWN' then raise exception 'FAIL no cooldown on a live code'; end if;
  if public.check_email_code(e, 'signup', 'h1') <> 'ok' then raise exception 'FAIL the refused request spoiled the live code'; end if;
  -- Another kind has nothing in the inbox yet, so it must be sent.
  if pg_temp.hint_of(format('select public.issue_email_code(%L, ''signin'', ''h3'')', e)) <> '' then raise exception 'FAIL a sign-up code blocked a sign-in code'; end if;
  if public.check_email_code(e, 'signin', 'h3') <> 'ok' then raise exception 'FAIL sign-in code'; end if;
  -- Used: signing out and straight back in sends a new one.
  perform public.clear_email_code(e, 'signin');
  if pg_temp.hint_of(format('select public.issue_email_code(%L, ''signin'', ''h4'')', e)) <> '' then raise exception 'FAIL a used code blocked the next one'; end if;
  -- Locked by five wrong tries: "Send a new code" works straight away.
  for i in 1..5 loop perform public.check_email_code(e, 'signin', 'bad'); end loop;
  if public.check_email_code(e, 'signin', 'h4') <> 'missing' then raise exception 'FAIL five tries did not lock'; end if;
  if pg_temp.hint_of(format('select public.issue_email_code(%L, ''signin'', ''h5'')', e)) <> '' then raise exception 'FAIL a locked code blocked the next one'; end if;
  -- Guessing is still capped: five sends an hour, whatever happens to the codes.
  perform public.clear_email_code(e, 'signin');
  perform public.issue_email_code(e, 'signin', 'h6');
  perform public.clear_email_code(e, 'signin');
  if pg_temp.hint_of(format('select public.issue_email_code(%L, ''signin'', ''h7'')', e)) <> 'TOO_MANY_CODES' then raise exception 'FAIL hourly cap'; end if;
  reset role;
  log := log || 'codes ok; ';

  -- ===== 2. Who opened the lesson =====
  select id into clar from public.subjects where slug = 'clarinet';
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (adm, 'v14-adm@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Ari Admin"}'),
    (fam, 'v14-fam@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Pat Parent"}'),
    (fam2, 'v14-fam2@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Lee Other"}'),
    (tut, 'v14-tut@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Patel"}');
  update public.profiles set role = 'admin' where id = adm;
  insert into public.students (family_id, first_name) values (fam, 'Leo') returning id into stu;
  insert into public.sessions (tutor_id, student_id, family_id, subject_id, start_at, duration_minutes, end_at, status, proposed_by, tutor_join_ack_at, family_join_ack_at)
  values (tut, stu, fam, clar, now() - interval '3 hours', 45, now() - interval '135 minutes', 'scheduled', 'family', now() - interval '3 hours', now() - interval '175 minutes')
  returning id into a;

  -- Before both sides have answered, each sees only its own side, so nobody's answer is coached.
  perform pg_temp.act_as(fam);
  select * into q from public.lesson_attendance(a);
  if q.family_joined_at is null or q.tutor_joined_at is not null then raise exception 'FAIL family sees the tutor''s side before answering'; end if;
  perform pg_temp.act_as(tut);
  select * into q from public.lesson_attendance(a);
  if q.tutor_joined_at is null or q.family_joined_at is not null then raise exception 'FAIL tutor sees the family''s side before logging'; end if;
  perform public.log_session(a, true, null, null, true);
  perform pg_temp.act_as(fam);
  perform public.answer_attendance(a, true, true);
  select * into q from public.lesson_attendance(a);
  if q.tutor_joined_at is null or q.family_joined_at is null then raise exception 'FAIL the record is not shared after both answered'; end if;
  perform pg_temp.act_as(fam2);
  if exists (select 1 from public.lesson_attendance(a)) then raise exception 'FAIL a stranger reads a lesson''s record'; end if;
  if exists (select 1 from public.review_queue(current_date)) then raise exception 'FAIL a family reads the review queue'; end if;

  perform pg_temp.act_as(adm);
  wk := date_trunc('week', (now() - interval '3 hours') at time zone 'America/New_York')::date;
  select * into q from public.review_queue(wk) where session_id = a;
  if q.tutor_joined_at is null or q.family_joined_at is null then raise exception 'FAIL reviewer can''t see who opened the lesson'; end if;
  select * into q from public.admin_list_sessions('confirmed', 1000) where id = a;
  if q.tutor_joined_at is null or q.family_joined_at is null then raise exception 'FAIL admin can''t see who opened the lesson'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  if pg_temp.hint_of(format('select * from public.lesson_attendance(%L)', a)) <> 'DENIED' then raise exception 'FAIL anon reads attendance'; end if;
  if pg_temp.hint_of('select * from public.review_queue(current_date)') <> 'DENIED' then raise exception 'FAIL anon reads the review queue'; end if;
  if pg_temp.hint_of('select * from public.admin_list_sessions()') <> 'DENIED' then raise exception 'FAIL anon lists lessons'; end if;
  reset role;
  if not (public.health_check() ->> 'attendance_record')::boolean then raise exception 'FAIL health'; end if;
  raise exception 'ALL V14 TESTS PASSED (rolled back): %attendance record ok', log;
end $test$;
