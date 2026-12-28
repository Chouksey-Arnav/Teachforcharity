-- Every admin page counts the same people: People, Home, All in one place and Match & approve.
-- Runs as real roles, then rolls everything back.
--   Success looks like:  ERROR: ALL V20 TESTS PASSED (rolled back): ...
create or replace function pg_temp.act_as(p uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.hint_of(q text) returns text language plpgsql as $$
declare h text;
begin execute q; return '';
exception when others then get stacked diagnostics h = pg_exception_hint; return coalesce(nullif(h, ''), sqlstate || ' ' || sqlerrm); end $$;
create or replace function pg_temp.total(p_board jsonb, p_label text) returns int language sql as $$
  select (x ->> 'total')::numeric::int from jsonb_array_elements(p_board -> 'totals') x where x ->> 'label' = p_label
$$;
create or replace function pg_temp.failing(p_checks jsonb) returns text language sql as $$
  select string_agg(x ->> 'key', ',' order by x ->> 'key') from jsonb_array_elements(p_checks) x where not (x ->> 'ok')::boolean
$$;

do $test$
declare
  adm uuid := gen_random_uuid(); par uuid := gen_random_uuid(); stu uuid := gen_random_uuid(); fresh uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); extut uuid := gen_random_uuid(); exfam uuid := gen_random_uuid();
  kid1 uuid; kid2 uuid; own uuid; ghost uuid; clar uuid; obo uuid;
  b0 jsonb; o0 jsonb; b jsonb; o jsonb; m jsonb; c jsonb; r record; n int; n0 int; i0 int; log text := '';
begin
  select id into clar from public.subjects where slug = 'clarinet';
  select id into obo from public.subjects where slug = 'oboe';
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (adm, 'v20-adm@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Ada Admin"}');
  update public.profiles set role = 'admin' where id = adm;
  perform pg_temp.act_as(adm);
  b0 := public.admin_program_board(); o0 := public.admin_overview();
  select coalesce(max(total_count), 0) into n0 from public.admin_people('student');
  select coalesce(max(total_count), 0) into i0 from public.admin_people();
  execute 'reset role';

  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (par, 'v20-par@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Rae Parent"}'),
    (stu, 'v20-stu@example.test', 'authenticated', 'authenticated', '{"role":"student","full_name":"Sol Student"}'),
    (fresh, 'v20-fresh@example.test', 'authenticated', 'authenticated', '{"role":"student","full_name":"Fern Fresh"}'),
    (t1, 'v20-t1@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Tia Tutor"}'),
    (t2, 'v20-t2@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Pen Ding"}'),
    (extut, 'v20-extut@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Was Tutor"}'),
    (exfam, 'v20-exfam@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Was Family"}');
  update public.profiles set onboarded_at = now() where id in (par, stu, t1, exfam);
  -- An admin's account that was once a tutor's.
  update public.profiles set role = 'admin' where id = extut;
  update public.tutor_profiles set guardian_email = 'v20-tp@example.test' where user_id = t1;  -- a new parent email clears any approval
  update public.tutor_profiles set guardian_approved_at = now(), status = 'active' where user_id = t1;
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels) values
    (t1, clar, 'advanced', 5, 'school', '{beginner}'), (extut, obo, 'advanced', 5, 'school', '{beginner}');
  insert into public.students (family_id, first_name, grade) values (par, 'Kidone', 7) returning id into kid1;
  insert into public.students (family_id, first_name, created_at) values (par, 'Kidtwo', now() + interval '1 second') returning id into kid2;  -- no grade yet
  insert into public.students (family_id, first_name) values (stu, 'Sol') returning id into own;
  insert into public.students (family_id, first_name, grade) values (exfam, 'Ghost', 8) returning id into ghost;
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (kid1, clar, 'beginner', 1, true), (ghost, obo, 'beginner', 1, true);
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone,
      ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
    select f, s, (select consent_version from public.app_settings), 'Rae Parent', 'Mother', '919-555-0100', true,true,true,true,true,true, 'Rae Parent'
    from (values (par, kid1), (exfam, ghost)) x(f, s);
  update public.profiles set role = 'admin' where id = exfam;  -- a test profile, left behind on an account that became an admin's
  -- A request nobody answered isn't a lesson.
  insert into public.teacherships (tutor_id, student_id, family_id, subject_id) values (t1, kid1, par, clar);
  set local session_replication_role = replica;
  insert into public.sessions (tutor_id, student_id, family_id, subject_id, start_at, end_at, duration_minutes, status, proposed_by)
    values (t1, kid1, par, clar, now() - interval '2 days', now() - interval '2 days' + interval '30 min', 30, 'expired', 'family');
  set local session_replication_role = origin;

  -- ===== 1. People lists every student, with or without a login =====
  perform pg_temp.act_as(adm);
  select max(total_count) into n from public.admin_people('student');
  if n <> n0 + 4 then raise exception 'FAIL Students tab: % (was %), expected 4 more', n, n0; end if;
  select max(total_count) into n from public.admin_people();
  if n <> i0 + 9 then raise exception 'FAIL Everyone tab: % (was %), expected 9 more', n, i0; end if;
  if exists (select 1 from public.admin_people(null, null, 500) group by id having count(*) > 1) then raise exception 'FAIL the same person is listed twice'; end if;
  select * into r from public.admin_people('student', 'Kidone');
  if r.id <> kid1 or r.email <> 'v20-par@example.test' or r.status <> 'approved' or r.detail not like '7th grade · Clarinet · %Rae Parent' or r.lessons <> 0
    then raise exception 'FAIL a child a parent added: %', r; end if;
  select * into r from public.admin_people('student', 'Kidtwo');
  if r.status <> 'awaiting parent' then raise exception 'FAIL a child with no consent: %', r; end if;
  if not exists (select 1 from public.admin_people('student', 'Fern')) then raise exception 'FAIL a student who just signed up is missing'; end if;
  if not exists (select 1 from public.admin_people('student', 'v20-par@example.test') where id = kid1) then raise exception 'FAIL can''t find a child by their parent''s email'; end if;
  if exists (select 1 from public.admin_people(null, 'Ghost')) then raise exception 'FAIL an admin''s test profile is listed as a student'; end if;
  -- The parent's row names every child, even one with no grade, and doesn't count the expired request as a lesson.
  select * into r from public.admin_people('parent', 'v20-par@example.test');
  if r.detail <> 'Kidone (7th), Kidtwo' or r.lessons <> 0 then raise exception 'FAIL the parent''s row: %', r; end if;
  if (select lessons from public.admin_people('tutor', 'v20-t1@example.test')) <> 0 then raise exception 'FAIL an expired request counts as a lesson'; end if;
  -- A child's row opens their parent's page.
  if public.admin_person(kid1) -> 'profile' ->> 'id' <> par::text or jsonb_array_length(public.admin_person(kid1) -> 'students') <> 2 then raise exception 'FAIL a child''s link'; end if;
  if public.admin_person(gen_random_uuid()) is not null then raise exception 'FAIL an unknown id opened a page'; end if;
  log := log || 'people ok; ';

  -- ===== 2. All in one place, Home and Match agree with it =====
  b := public.admin_program_board(); o := public.admin_overview(); m := public.admin_match_board();
  if jsonb_array_length(b -> 'students') - jsonb_array_length(b0 -> 'students') <> 3 then raise exception 'FAIL board students'; end if;
  if pg_temp.total(b, 'Students signed up') - pg_temp.total(b0, 'Students signed up') <> 3 then raise exception 'FAIL total students'; end if;
  if pg_temp.total(b, 'Waivers signed') - pg_temp.total(b0, 'Waivers signed') <> 1 then raise exception 'FAIL total waivers'; end if;
  if pg_temp.total(b, 'Tutors signed up') - pg_temp.total(b0, 'Tutors signed up') <> 2 then raise exception 'FAIL total tutors'; end if;
  if pg_temp.total(b, 'Tutors approved') - pg_temp.total(b0, 'Tutors approved') <> 1 then raise exception 'FAIL total approved'; end if;
  if (select (x ->> 'students')::int + (x ->> 'joining')::int from jsonb_array_elements(b -> 'instruments') x where x ->> 'name' = 'Oboe')
     is distinct from (select (x ->> 'students')::int + (x ->> 'joining')::int from jsonb_array_elements(b0 -> 'instruments') x where x ->> 'name' = 'Oboe')
    then raise exception 'FAIL admin accounts count as playing or teaching an instrument'; end if;
  if jsonb_array_length(m -> 'students') <> pg_temp.total(b, 'Students signed up') then raise exception 'FAIL Match and All in one place disagree'; end if;
  if (o -> 'people' ->> 'student')::int - coalesce((o0 -> 'people' ->> 'student')::int, 0) <> 4 then raise exception 'FAIL Home students'; end if;
  if (o ->> 'students_with_consent')::int - (o0 ->> 'students_with_consent')::int <> 1 or (o ->> 'students')::int - (o0 ->> 'students')::int <> 3 then raise exception 'FAIL Home consent'; end if;
  for r in select k, v from (values ('student'), ('parent'), ('tutor'), ('admin'), ('reviewer')) x(k), lateral (select coalesce(max(total_count), 0) v from public.admin_people(k)) y loop
    if r.v <> coalesce((o -> 'people' ->> r.k)::int, 0) then raise exception 'FAIL the % tab says % but lists %', r.k, o -> 'people' ->> r.k, r.v; end if;
  end loop;
  log := log || 'pages agree ok; ';

  -- ===== 3. The checks pass on good data and catch bad data =====
  c := public.admin_data_checks();
  if pg_temp.failing(c) is not null then raise exception 'FAIL checks on good data: %', c; end if;
  if (select (x ->> 'note') from jsonb_array_elements(c) x where x ->> 'key' = 'test_profiles') is null then raise exception 'FAIL the admin''s test profile isn''t mentioned'; end if;
  execute 'reset role';
  update public.tutor_profiles set guardian_approved_at = null where user_id = t1;
  update public.tutor_profiles set status = 'active' where user_id = t1;
  delete from public.tutor_profiles where user_id = t2;
  alter table public.students disable trigger admin_live_ping;
  perform pg_temp.act_as(adm);
  c := public.admin_data_checks();
  if pg_temp.failing(c) <> 'live_updates,tutor_approvals,tutor_profiles' then raise exception 'FAIL checks missed bad data: %', pg_temp.failing(c); end if;
  log := log || 'checks ok; ';

  -- ===== 4. Admins only =====
  perform pg_temp.act_as(par);
  if pg_temp.hint_of('select public.admin_data_checks()') <> 'FORBIDDEN' or pg_temp.hint_of(format('select public.admin_person(%L)', kid1)) <> 'FORBIDDEN'
     or pg_temp.hint_of('select * from public.admin_people()') <> 'FORBIDDEN' then raise exception 'FAIL a parent read admin data'; end if;
  execute 'reset role';
  if has_function_privilege('anon', 'public.admin_data_checks()', 'execute') then raise exception 'FAIL anon can call the checks'; end if;
  log := log || 'admins only ok; ';

  -- ===== 5. A tutor is never offered an admin's test profile =====
  update public.tutor_profiles set guardian_approved_at = now(), status = 'active' where user_id = t1;
  update public.app_settings set tutor_requests = true;
  perform pg_temp.act_as(t1);
  if not exists (select 1 from public.list_students_for_tutor() where student_id = kid1) then raise exception 'FAIL the tutor lost a real student'; end if;
  if exists (select 1 from public.list_students_for_tutor() where student_id = ghost) then raise exception 'FAIL a tutor can see an admin''s test profile'; end if;
  execute 'reset role';
  log := log || 'tutor list ok';

  raise exception 'ALL V20 TESTS PASSED (rolled back): %', log;
end $test$;
