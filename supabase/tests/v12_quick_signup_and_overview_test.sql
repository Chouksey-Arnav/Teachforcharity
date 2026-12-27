-- Exact-instrument matching, booking edge cases, the short sign-up, and the read-only overview.
-- Runs as real roles, including attacks that must be refused, then rolls everything back.
--   Success looks like:  ERROR: ALL V12 TESTS PASSED (rolled back): ...
do $test$
declare
  t1 uuid := gen_random_uuid(); f1 uuid := gen_random_uuid(); f2 uuid := gen_random_uuid(); ad uuid := gen_random_uuid();
  clar uuid; sax uuid; s1 uuid; s2 uuid; a uuid; j jsonb; n int; ok boolean; hint text; v text; log text := ''; r record;
  d3 timestamptz := ((current_date + 3)::timestamp + time '17:00') at time zone 'America/New_York';
  d4 timestamptz := ((current_date + 4)::timestamp + time '17:00') at time zone 'America/New_York';
begin
  -- These tests cover families and tutors finding each other, which is off by default (the admin matches).
  update public.app_settings set self_matching = true;
  select id into clar from public.subjects where slug = 'clarinet';
  select id into sax from public.subjects where slug = 'alto-saxophone';
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (t1, 'v12-t1@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}'),
    (f1, 'v12-f1@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Pat Parent"}'),
    (f2, 'v12-f2@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Robin Parent"}'),
    (ad, 'v12-ad@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Ari Admin"}');
  update public.profiles set role = 'admin' where id = ad;
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels)
    values (t1, clar, 'advanced', 5, 'all_district', '{beginner,developing}');
  update public.profiles set onboarded_at = now() where id = t1;
  update public.tutor_profiles set status = 'active', meet_url = 'https://meet.google.com/abc-defg-hij', max_students = 3, session_minutes = '{30,45}',
    availability = array(select d || '_evening' from unnest('{mon,tue,wed,thu,fri,sat,sun}'::text[]) d) where user_id = t1;

  -- ===== 1. The short sign-up: no goals, no learning style, no schedule =====
  perform set_config('request.jwt.claims', json_build_object('sub', f1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.students (family_id, first_name, grade, notes) values (f1, 'Leo', 7, 'Just starting out and excited.') returning id into s1;
  -- "How long have they played?" isn't asked, so it is stored as unknown, never as a made-up 0.
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (s1, clar, 'beginner', null, true);
  update public.profiles set full_name = 'Pat Parent', phone = '(919) 555-0100' where id = f1;
  perform public.attest_guardian();
  perform public.accept_terms('terms');
  -- The waiver can't be skipped.
  begin perform public.complete_onboarding(); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL sign-up finished without a signed consent form'; end if;
  perform public.sign_consent(s1, 'Pat Parent', 'Mother', '(919) 555-0100', 'Pat Parent', true, true, true, true, true, true, null);
  perform public.complete_onboarding();
  if not exists (select 1 from public.list_tutors(array[clar]) where tutor_id = t1) then raise exception 'FAIL new student cannot see a matching tutor'; end if;
  execute 'reset role';
  log := log || 'short sign-up ok; ';

  -- ===== 2. Same instrument or no match =====
  insert into public.students (family_id, first_name, grade) values (f2, 'Ana', 6) returning id into s2;
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (s2, sax, 'beginner', 1, true);
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone,
    ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
  values (f2, s2, (select consent_version from public.app_settings), 'Robin Parent', 'Father', '919-555-0100', true,true,true,true,true,true, 'Robin Parent');
  update public.profiles set onboarded_at = now() where id = f2;
  insert into public.instrument_waitlist (student_id, subject_id) values (s2, sax);
  perform set_config('request.jwt.claims', json_build_object('sub', f2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.book_lesson(s2, t1, sax, d3, 45); ok := false;
  exception when others then get stacked diagnostics hint = pg_exception_hint; ok := hint = 'SUBJECT_MISMATCH'; end;
  if not ok then raise exception 'FAIL a saxophone student booked a clarinet tutor (hint=%)', hint; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.tutor_offer(s2, sax); ok := false;
  exception when others then get stacked diagnostics hint = pg_exception_hint, v = message_text; ok := hint = 'SUBJECT_MISMATCH' and v !~ 'related'; end;
  if not ok then raise exception 'FAIL a clarinet tutor offered saxophone lessons (hint=%, %)', hint, v; end if;
  begin perform public.tutor_propose_session(s2, sax, d3, 45, null, 1, true); ok := false;
  exception when others then get stacked diagnostics hint = pg_exception_hint, v = message_text; ok := hint = 'SUBJECT_MISMATCH' and v !~ 'related'; end;
  if not ok then raise exception 'FAIL a clarinet tutor proposed a saxophone lesson (hint=%, %)', hint, v; end if;
  execute 'reset role';
  if private.notify_waitlist(t1) <> 0 then raise exception 'FAIL a saxophone waiter was emailed about a clarinet tutor'; end if;
  select x into j from jsonb_array_elements(public.public_instrument_supply()) x where x ->> 'slug' = 'alto-saxophone';
  if (j ->> 'related')::int <> 0 then raise exception 'FAIL the public finder still counts related tutors'; end if;
  log := log || 'same instrument only ok; ';

  -- ===== 3. A tutor can propose to a student they've never talked to =====
  perform set_config('request.jwt.claims', json_build_object('sub', t1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.student_profile_for_tutor(s1); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a stranger tutor read a student''s private note'; end if;
  if (select count(*) from public.list_students_for_tutor(p_student => s1)) <> 1 then raise exception 'FAIL directory row missing for a new student'; end if;
  a := public.tutor_propose_session(s1, clar, d3, 45, null, 1, true);
  execute 'reset role';
  log := log || 'propose to new student ok; ';

  -- ===== 4. Withdrawing something that already ran out of time says so, and emails nobody =====
  -- As long as nothing was really cancelled, nobody may be told that it was.
  update public.sessions set start_at = now() - interval '1 hour', end_at = now() - interval '15 minutes' where id = a;
  select count(*) into n from public.email_outbox;
  perform set_config('request.jwt.claims', json_build_object('sub', t1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.cancel_session(a); ok := false;
  exception when others then get stacked diagnostics hint = pg_exception_hint; ok := hint = 'EXPIRED'; end;
  execute 'reset role';
  if not ok then raise exception 'FAIL an expired request was "cancelled" (hint=%)', hint; end if;
  if (select count(*) from public.email_outbox) <> n then raise exception 'FAIL an email went out about a cancel that never happened'; end if;
  update public.sessions set status = 'cancelled' where id = a;
  log := log || 'expired withdraw ok; ';

  -- ===== 5. Full booking, both ends =====
  perform set_config('request.jwt.claims', json_build_object('sub', f1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  j := public.book_lesson(s1, t1, clar, d4, 45);
  a := (j ->> 'id')::uuid;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', t1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if not exists (select 1 from public.my_sessions('action') where id = a and awaiting_me) then raise exception 'FAIL the tutor does not see the request'; end if;
  -- Asking for a lesson opens the note to that tutor (and only then).
  if public.student_profile_for_tutor(s1) ->> 'notes' is distinct from 'Just starting out and excited.' then raise exception 'FAIL the tutor can''t read the description after a request'; end if;
  perform public.respond_session(a, 'accept');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', f1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if not exists (select 1 from public.my_sessions('upcoming') where id = a and status = 'scheduled') then raise exception 'FAIL the family does not see the booking'; end if;
  execute 'reset role';
  log := log || 'book + accept ok; ';

  -- ===== 6. The overview: right numbers, no personal details, closed to the website's roles =====
  for r in select table_name, column_name from information_schema.columns where table_schema = 'overview' loop
    if r.column_name ~* 'name|email|phone|school|county|parent|guardian|note|_id$|^id$' then raise exception 'FAIL overview.% has a personal column: %', r.table_name, r.column_name; end if;
  end loop;
  select count(distinct table_name) into n from information_schema.columns where table_schema = 'overview';
  if n <> 5 then raise exception 'FAIL expected 5 overview views, found %', n; end if;
  foreach v in array array['program_totals', 'students', 'tutors', 'lessons', 'instruments'] loop
    execute format('select coalesce(string_agg(x::text, '' ''), '''') from overview.%I x', v) into hint;
    if hint ~ 'Leo|Ana|Maya|Rodriguez|Pat Parent|example\.test|555-0100|excited' then raise exception 'FAIL overview.% shows a real person', v; end if;
    foreach hint in array array['anon', 'authenticated', 'service_role'] loop
      if has_schema_privilege(hint, 'overview', 'usage') or has_table_privilege(hint, format('overview.%I', v), 'select') then
        raise exception 'FAIL % can read overview.%', hint, v;
      end if;
    end loop;
  end loop;
  if (select "Status" from overview.students where "Student" = (select label from private.board_students where student_id = s1)) <> 'First lesson booked'
    then raise exception 'FAIL wrong status for a booked student'; end if;
  if (select "Status" from overview.students where "Student" = (select label from private.board_students where student_id = s2)) <> 'Waiting for a tutor to join'
    then raise exception 'FAIL wrong status for a student with no tutor'; end if;
  if (select "Status" from overview.instruments where "Instrument" = 'Alto Saxophone') <> 'Needs a tutor' then raise exception 'FAIL uncovered instrument not flagged'; end if;
  if (select "Total"::int from overview.program_totals where "What we count" = 'Lessons booked') <> (select count(*) from public.sessions where status = 'scheduled')
    then raise exception 'FAIL wrong lesson total'; end if;

  -- A tutor with no open spot doesn't cover an instrument, and nobody "needs" an instrument no student plays.
  if (select "Status" from overview.instruments where "Instrument" = 'Clarinet') <> 'Covered' then raise exception 'FAIL an open tutor does not cover Clarinet'; end if;
  update public.tutor_profiles set accepting_students = false where user_id in (select ts.tutor_id from public.tutor_subjects ts join public.subjects sub on sub.id = ts.subject_id where sub.name = 'Clarinet');
  if not exists (select 1 from overview.instruments where "Instrument" = 'Clarinet' and "Tutors ready" = 0 and "Status" = 'No open spots')
    then raise exception 'FAIL a tutor who takes nobody still covers Clarinet'; end if;
  if (select "Total"::int from overview.program_totals where "What we count" = 'Instruments needing a tutor')
     <> (select count(*) from overview.instruments where "Status" <> 'Covered' and "Students" + "On the waitlist" > 0)
    then raise exception 'FAIL wrong count of instruments needing a tutor'; end if;

  -- The admin console's copy has names, so it's for admins only.
  perform set_config('request.jwt.claims', json_build_object('sub', f1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.admin_program_board(); ok := false; exception when others then get stacked diagnostics hint = pg_exception_hint; ok := hint = 'FORBIDDEN'; end;
  if not ok then raise exception 'FAIL a parent read the admin board'; end if;
  execute 'reset role';
  if has_function_privilege('anon', 'public.admin_program_board()', 'execute') then raise exception 'FAIL anon can call the admin board'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ad, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  j := public.admin_program_board();
  execute 'reset role';
  if not exists (select 1 from jsonb_array_elements(j -> 'students') x where x ->> 'name' = 'Leo' and x ->> 'status' = 'First lesson booked') then raise exception 'FAIL admin board is missing Leo: %', j -> 'students'; end if;
  log := log || 'overview private + correct ok; ';

  -- ===== 7. Every table explains itself =====
  select string_agg(c.relname, ', ') into v from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
  where ns.nspname in ('public', 'overview') and c.relkind in ('r', 'v') and obj_description(c.oid, 'pg_class') is null;
  if v is not null then raise exception 'FAIL tables without a description: %', v; end if;
  log := log || 'descriptions ok; ';

  raise exception 'ALL V12 TESTS PASSED (rolled back): %', log;
end $test$;
