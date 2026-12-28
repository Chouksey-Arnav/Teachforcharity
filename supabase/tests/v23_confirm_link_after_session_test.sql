-- The confirm link goes out after every session, whether or not the tutor has logged it.
-- Runs as real roles, then rolls back.
--   Success looks like:  ERROR: ALL V23 TESTS PASSED (rolled back): ...
create or replace function pg_temp.act_as(p uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.act_as_server() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end $$;
create or replace function pg_temp.hint_of(q text) returns text language plpgsql as $$
declare h text;
begin execute q; return '';
exception when others then get stacked diagnostics h = pg_exception_hint; return case when sqlstate = '42501' then 'DENIED' else coalesce(nullif(h, ''), sqlstate || ' ' || sqlerrm) end; end $$;
create or replace function pg_temp.mails(p_template text, p_session uuid) returns int language sql security definer as $$
  select count(*)::int from public.email_outbox where template = p_template and payload ->> 'session_id' = p_session::text $$;
create or replace function pg_temp.age(p_user uuid, p_minutes int) returns void language sql security definer as $$
  update public.updates set updated_at = updated_at - make_interval(mins => p_minutes), pending_since = pending_since - make_interval(mins => p_minutes),
    emailed_at = emailed_at - make_interval(mins => p_minutes) where user_id = p_user;
  update public.update_email_log set sent_at = sent_at - make_interval(mins => p_minutes) where user_id = p_user $$;
-- A booked lesson that ended an hour ago.
create or replace function pg_temp.lesson(t uuid, st uuid, f uuid, sub uuid, hrs int) returns uuid language sql security definer as $$
  insert into public.sessions (tutor_id, student_id, family_id, subject_id, start_at, duration_minutes, end_at, status, proposed_by)
  values (t, st, f, sub, now() - make_interval(hours => hrs), 30, now() - make_interval(hours => hrs) + interval '30 minutes', 'scheduled', 'family') returning id $$;

do $test$
declare
  t uuid := gen_random_uuid(); kid uuid := gen_random_uuid(); s_kid uuid; clar uuid;
  a uuid; b uuid; c uuid; d uuid; e uuid; f uuid; g uuid; j jsonb; log text := '';
begin
  select id into clar from public.subjects where slug = 'clarinet';
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (t, 'v23-t@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}'),
    (kid, 'v23-kid@example.test', 'authenticated', 'authenticated', '{"role":"family","account_kind":"student","full_name":"Leo"}');
  update public.tutor_profiles set status = 'active', accepting_students = true, max_students = 6, meet_url = 'https://meet.google.com/abc-defg-hij',
    guardian_name = 'Gale', guardian_email = 'v23-tp@example.test' where user_id = t;
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels) values (t, clar, 'advanced', 5, 'school', '{beginner,developing}');
  select id into s_kid from public.students where family_id = kid;
  if s_kid is null then insert into public.students (family_id, first_name) values (kid, 'Leo') returning id into s_kid; end if;
  insert into public.guardians (student_id, account_id, name, email, token_hash, token_expires_at)
    values (s_kid, kid, 'Dana Parent', 'v23-dana@example.test', 'v23hash', now() + interval '30 days');
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone,
    ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
  values (kid, s_kid, (select consent_version from public.app_settings), 'Dana Parent', 'Mother', '919-555-0100', true,true,true,true,true,true, 'Dana Parent');
  update public.students set grade = 7 where id = s_kid;
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (s_kid, clar, 'developing', 1, true);
  update public.profiles set onboarded_at = now(), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id in (t, kid);
  update public.profiles set account_kind = 'student' where id = kid;
  insert into public.teacherships (tutor_id, student_id, family_id, subject_id) values (t, s_kid, kid, clar);
  a := pg_temp.lesson(t, s_kid, kid, clar, 3);   -- ended two and a half hours ago
  b := pg_temp.lesson(t, s_kid, kid, clar, 1);   -- ended 30 minutes ago: the tutor still has time to log it
  c := pg_temp.lesson(t, s_kid, kid, clar, 30);  -- ended over a day ago: too late to start asking by email
  d := pg_temp.lesson(t, s_kid, kid, clar, 4);   -- the family answers first
  e := pg_temp.lesson(t, s_kid, kid, clar, 6);   -- the tutor says it didn't happen
  f := pg_temp.lesson(t, s_kid, kid, clar, 8);   -- the tutor logged it already
  insert into public.sessions (tutor_id, student_id, family_id, subject_id, start_at, duration_minutes, end_at, status, proposed_by)
  values (t, s_kid, kid, clar, now() - interval '10 hours', 30, now() - interval '9 hours 30 minutes', 'cancelled', 'family') returning id into g;

  perform pg_temp.act_as(kid);
  perform public.answer_attendance(d, true, true);
  perform pg_temp.act_as(t);
  perform public.log_session(f, true, null, null, true);
  if pg_temp.hint_of('select private.ask_after_lessons(false)') <> 'DENIED' then raise exception 'FAIL a user can start the emails'; end if;
  execute 'reset role';

  -- ===== 1. Who gets the link, and when =====
  perform private.ask_after_lessons(true);
  if pg_temp.mails('session_confirm_request', a) <> 0 then raise exception 'FAIL emailed at night'; end if;
  perform private.ask_after_lessons(false);
  perform private.ask_after_lessons(false);
  if pg_temp.mails('session_confirm_request', a) <> 1 then raise exception 'FAIL % emails after the session', pg_temp.mails('session_confirm_request', a); end if;
  if pg_temp.mails('session_confirm_request', b) <> 0 then raise exception 'FAIL emailed within the hour'; end if;
  if pg_temp.mails('session_confirm_request', c) <> 0 then raise exception 'FAIL emailed about an old session'; end if;
  if pg_temp.mails('session_confirm_request', d) <> 0 then raise exception 'FAIL emailed though already answered'; end if;
  if pg_temp.mails('session_confirm_request', f) <> 1 then raise exception 'FAIL % emails for a logged session', pg_temp.mails('session_confirm_request', f); end if;
  if pg_temp.mails('session_confirm_request', g) <> 0 then raise exception 'FAIL emailed about a cancelled session'; end if;
  select payload into j from public.email_outbox where template = 'session_confirm_request' and payload ->> 'session_id' = a::text;
  if (j ->> 'logged')::boolean is not false then raise exception 'FAIL claims the tutor logged it: %', j; end if;
  select payload into j from public.email_outbox where template = 'session_confirm_request' and payload ->> 'session_id' = f::text;
  if (j ->> 'logged')::boolean is not true then raise exception 'FAIL does not say the tutor logged it: %', j; end if;
  if pg_get_functiondef('private.run_maintenance()'::regprocedure) !~ 'private\.ask_after_lessons\(\)' then raise exception 'FAIL not scheduled'; end if;
  log := log || 'who and when ok; ';

  -- ===== 2. The link works before the tutor logs; the answer counts the moment they do =====
  j := public.lesson_for_link(a);
  if (j ->> 'waiting')::boolean is not true or j ->> 'answer' is not null then raise exception 'FAIL link page: %', j; end if;
  perform pg_temp.act_as_server();
  if public.confirm_session_by_link(a, true, null) <> 'scheduled' then raise exception 'FAIL early answer'; end if;
  execute 'reset role';
  j := public.lesson_for_link(a);
  if (j ->> 'waiting')::boolean or j ->> 'answer' <> 'present' then raise exception 'FAIL still asking: %', j; end if;
  perform pg_temp.act_as(t);
  if public.log_session(a, true, null, null, true) <> 'confirmed' then raise exception 'FAIL not confirmed on logging'; end if;
  execute 'reset role';
  if pg_temp.mails('session_confirm_request', a) <> 1 then raise exception 'FAIL asked again after an answer'; end if;
  log := log || 'early answer ok; ';

  -- ===== 3. Unanswered, then the tutor logs it: the student hears that too, still one line in Updates =====
  update public.sessions set start_at = start_at - interval '1 hour', end_at = end_at - interval '1 hour' where id = b;
  perform private.ask_after_lessons(false);
  perform pg_temp.act_as(t);
  if public.log_session(b, true, null, null, true) <> 'completed' then raise exception 'FAIL log'; end if;
  execute 'reset role';
  if pg_temp.mails('session_confirm_request', b) <> 2 then raise exception 'FAIL % emails, not one after the session and one after the log', pg_temp.mails('session_confirm_request', b); end if;
  if (select count(*) from public.updates where user_id = kid and group_key = 'confirm:' || b and read_at is null) <> 1 then raise exception 'FAIL two lines in Updates'; end if;
  log := log || 'then logged ok; ';

  -- ===== 4. The tutor says it didn't happen: nobody is asked any more, and an old link says so =====
  if pg_temp.mails('session_confirm_request', e) <> 1 then raise exception 'FAIL e not asked'; end if;
  perform pg_temp.act_as(t);
  perform public.log_session(e, false, null, null, true);
  execute 'reset role';
  if exists (select 1 from public.updates where user_id = kid and group_key = 'confirm:' || e and read_at is null) then raise exception 'FAIL still asking about a cancelled session'; end if;
  j := public.lesson_for_link(e);
  if (j ->> 'waiting')::boolean or j ->> 'status' <> 'cancelled' then raise exception 'FAIL old link: %', j; end if;
  -- Before the end, the link asks nothing.
  update public.sessions set start_at = now() - interval '5 minutes', end_at = now() + interval '25 minutes', status = 'scheduled', family_attendance = null where id = g;
  if (public.lesson_for_link(g) ->> 'waiting')::boolean then raise exception 'FAIL asking during the session'; end if;
  log := log || 'cancelled ok; ';

  raise exception 'ALL V23 TESTS PASSED (rolled back): %', log;
end $test$;
