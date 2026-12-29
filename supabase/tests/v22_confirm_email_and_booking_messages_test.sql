-- The confirmation email after a lesson, its one reminder, and messages about booking being emailed within minutes.
-- Runs as real roles, then rolls back.
--   Success looks like:  ERROR: ALL V22 TESTS PASSED (rolled back): ...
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
  t uuid := gen_random_uuid(); kid uuid := gen_random_uuid(); s_kid uuid; clar uuid; th uuid;
  a uuid; b uuid; c uuid; d uuid; j jsonb; m uuid; log text := ''; x text;
begin
  -- These cover the two-step review, which is what happens with automatic hours switched off (v24 covers on).
  update public.app_settings set auto_verify_hours = false;
  select id into clar from public.subjects where slug = 'clarinet';
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (t, 'v22-t@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}'),
    (kid, 'v22-kid@example.test', 'authenticated', 'authenticated', '{"role":"family","account_kind":"student","full_name":"Leo"}');
  update public.tutor_profiles set status = 'active', accepting_students = true, max_students = 6, meet_url = 'https://meet.google.com/abc-defg-hij',
    guardian_name = 'Gale', guardian_email = 'v22-tp@example.test' where user_id = t;
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels) values (t, clar, 'advanced', 5, 'school', '{beginner,developing}');
  select id into s_kid from public.students where family_id = kid;
  if s_kid is null then insert into public.students (family_id, first_name) values (kid, 'Leo') returning id into s_kid; end if;
  insert into public.guardians (student_id, account_id, name, email, token_hash, token_expires_at)
    values (s_kid, kid, 'Dana Parent', 'v22-dana@example.test', 'v22hash', now() + interval '30 days');
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone,
    ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
  values (kid, s_kid, (select consent_version from public.app_settings), 'Dana Parent', 'Mother', '919-555-0100', true,true,true,true,true,true, 'Dana Parent');
  update public.students set grade = 7 where id = s_kid;
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (s_kid, clar, 'developing', 1, true);
  update public.profiles set onboarded_at = now(), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id in (t, kid);
  update public.profiles set account_kind = 'student' where id = kid;
  insert into public.teacherships (tutor_id, student_id, family_id, subject_id) values (t, s_kid, kid, clar);
  a := pg_temp.lesson(t, s_kid, kid, clar, 2);
  b := pg_temp.lesson(t, s_kid, kid, clar, 4);
  c := pg_temp.lesson(t, s_kid, kid, clar, 6);
  d := pg_temp.lesson(t, s_kid, kid, clar, 8);

  -- ===== 1. Logging a lesson emails the student, once, and lands in their Updates =====
  perform pg_temp.act_as(t);
  if public.log_session(a, true, null, null, true) <> 'completed' then raise exception 'FAIL not completed'; end if;
  if pg_temp.hint_of(format('select public.log_session(%L, true, null, null, true)', a)) <> 'ALREADY_LOGGED' then raise exception 'FAIL logged twice'; end if;
  if pg_temp.hint_of(format('select private.ask_to_confirm(%L, ''session_confirm_request'')', a)) <> 'DENIED' then raise exception 'FAIL a user can send the email themselves'; end if;
  execute 'reset role';
  if pg_temp.mails('session_confirm_request', a) <> 1 then raise exception 'FAIL % confirmation emails', pg_temp.mails('session_confirm_request', a); end if;
  select payload || jsonb_build_object('to', to_email) into j from public.email_outbox where template = 'session_confirm_request' and payload ->> 'session_id' = a::text;
  if j ->> 'to' <> 'v22-kid@example.test' or j ->> 'other_name' <> 'Maya R.' or j ->> 'student_name' <> 'Leo' or (j ->> 'self')::boolean is not true then
    raise exception 'FAIL email payload: %', j; end if;
  if not exists (select 1 from public.updates where user_id = kid and group_key = 'confirm:' || a and read_at is null) then raise exception 'FAIL not in Updates'; end if;
  -- "It didn't happen" asks nothing.
  perform pg_temp.act_as(t);
  if public.log_session(d, false, null, null, true) <> 'cancelled' then raise exception 'FAIL not cancelled'; end if;
  execute 'reset role';
  if pg_temp.mails('session_confirm_request', d) <> 0 then raise exception 'FAIL asked about a lesson that did not happen'; end if;
  log := log || 'email on logging ok; ';

  -- ===== 2. Yes from the link: verified at once, the tutor hears, the question goes away, a second tap changes nothing =====
  perform pg_temp.act_as_server();
  if public.confirm_session_by_link(a, true, null) <> 'confirmed' then raise exception 'FAIL link did not confirm'; end if;
  if pg_temp.hint_of(format('select public.confirm_session_by_link(%L, false, ''changed my mind'')', a)) <> 'ALREADY_ANSWERED' then raise exception 'FAIL answered twice'; end if;
  execute 'reset role';
  if (select status from public.sessions where id = a) <> 'confirmed' then raise exception 'FAIL not confirmed'; end if;
  if exists (select 1 from public.updates where user_id = kid and group_key = 'confirm:' || a and read_at is null) then raise exception 'FAIL still asking in Updates'; end if;
  if not exists (select 1 from public.updates where user_id = t and kind = 'lesson_confirmed' and payload ->> 'session_id' = a::text and read_at is null) then
    raise exception 'FAIL the tutor was not told'; end if;
  perform pg_temp.act_as(t);
  if (select coalesce(sum(duration_minutes), 0) from public.my_sessions('all') where status in ('confirmed', 'verified')) <> 30 then raise exception 'FAIL hours not counted'; end if;
  if pg_temp.hint_of(format('select public.confirm_session_by_link(%L, true)', b)) <> 'DENIED' then raise exception 'FAIL a tutor confirmed their own lesson'; end if;
  execute 'reset role';
  log := log || 'confirm + hours ok; ';

  -- ===== 3. Answered on the site first: no email =====
  perform pg_temp.act_as(kid);
  perform public.answer_attendance(b, true, true);
  perform pg_temp.act_as(t);
  if public.log_session(b, true, null, null, true) <> 'confirmed' then raise exception 'FAIL earlier answer not applied'; end if;
  execute 'reset role';
  if pg_temp.mails('session_confirm_request', b) <> 0 then raise exception 'FAIL asked although already answered'; end if;

  -- ===== 4. One reminder, a day later, and never again =====
  perform pg_temp.act_as(t);
  perform public.log_session(c, true, null, null, true);
  execute 'reset role';
  perform private.run_maintenance();
  if pg_temp.mails('confirm_reminder', c) <> 0 then raise exception 'FAIL reminded straight away'; end if;
  update public.sessions set tutor_logged_at = now() - interval '25 hours' where id in (a, b, c);
  perform private.run_maintenance();
  perform private.run_maintenance();
  if pg_temp.mails('confirm_reminder', c) <> 1 then raise exception 'FAIL % reminders', pg_temp.mails('confirm_reminder', c); end if;
  if pg_temp.mails('confirm_reminder', a) + pg_temp.mails('confirm_reminder', b) <> 0 then raise exception 'FAIL reminded about answered lessons'; end if;
  if (select count(*) from public.updates where user_id = kid and group_key = 'confirm:' || c and read_at is null) <> 1 then raise exception 'FAIL the reminder is a second update'; end if;
  log := log || 'reminder ok; ';

  -- ===== 5. What counts as booking =====
  foreach x in array array['Can we book a lesson?', 'What time works for you?', 'Are you free Tuesday', 'can’t make it', 'I need to reschedule', 'How about 4:30 pm', 'Let''s set up a first lesson', 'Please CANCEL', 'Does Thursday work?', 'How about Friday?'] loop
    if not private.message_is_booking(x, null) then raise exception 'FAIL not booking: %', x; end if;
  end loop;
  foreach x in array array['Please bring your book', 'This time play it slower', 'Turn to page 5 in the book', 'Great job in the lesson!', 'Practice your scales before the next lesson', 'Feel free to ask', '', 'my facebook', 'Great job on Thursday!'] loop
    if private.message_is_booking(x, null) then raise exception 'FAIL counted as booking: %', x; end if;
  end loop;
  if private.message_is_booking(null, null) or not private.message_is_booking(null, 'family_suggest_time') or private.message_is_booking('book a lesson', 'tutor_great_work') then
    raise exception 'FAIL quick messages'; end if;

  -- ===== 6. A booking message is emailed in 2 minutes by day, waits for morning at night, once per half hour =====
  th := private.ensure_thread(t, s_kid, kid);
  perform pg_temp.act_as(kid);
  m := public.send_message(th, 'family_suggest_time', null);
  if m is null then raise exception 'FAIL message not sent'; end if;
  execute 'reset role';
  if private.run_update_emails(false) <> 0 then raise exception 'FAIL emailed before 2 minutes'; end if;
  perform pg_temp.age(t, 3);
  if private.run_update_emails(true) <> 0 then raise exception 'FAIL booking message emailed at night'; end if;
  if private.run_update_emails(false) <> 1 then raise exception 'FAIL booking message not emailed'; end if;
  select payload into j from public.email_outbox where template = 'new_message' and to_email = 'v22-t@example.test' order by id desc limit 1;
  if (j ->> 'booking')::boolean is not true or (j ->> 'urgent')::boolean or j ->> 'thread_id' <> th::text then raise exception 'FAIL booking email payload: %', j; end if;
  perform pg_temp.act_as(kid);
  perform public.send_message(th, 'both_other_time', null);
  execute 'reset role';
  perform pg_temp.age(t, 5);
  if private.run_update_emails(false) <> 0 then raise exception 'FAIL a second email within half an hour'; end if;
  perform pg_temp.age(t, 30);
  if private.run_update_emails(false) <> 1 then raise exception 'FAIL the next one never came'; end if;
  log := log || 'booking messages ok; ';

  raise exception 'ALL V22 TESTS PASSED (rolled back): %', log;
end $test$;
