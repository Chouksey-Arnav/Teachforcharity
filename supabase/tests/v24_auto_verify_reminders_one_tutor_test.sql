-- Hours verified the moment a student confirms, the "book the next one" email, and one tutor per student.
-- Runs as real roles, then rolls back.
--   Success looks like:  ERROR: ALL V24 TESTS PASSED (rolled back): ...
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
create or replace function pg_temp.lesson(t uuid, st uuid, f uuid, sub uuid, p_ago interval, p_status public.session_status default 'scheduled') returns uuid language sql security definer as $$
  insert into public.sessions (tutor_id, student_id, family_id, subject_id, start_at, duration_minutes, end_at, status, proposed_by)
  values (t, st, f, sub, now() - p_ago - interval '45 minutes', 45, now() - p_ago, p_status, 'family') returning id $$;
create or replace function pg_temp.person(p uuid, p_email text, p_role text, p_name text, p_kind text default null) returns void language sql security definer as $$
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (p, p_email, 'authenticated', 'authenticated', jsonb_strip_nulls(jsonb_build_object('role', p_role, 'full_name', p_name, 'account_kind', p_kind)));
  update public.profiles set onboarded_at = now(), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id = p $$;
create or replace function pg_temp.consent(p_family uuid, p_student uuid) returns void language sql security definer as $$
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone,
    ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
  values (p_family, p_student, (select consent_version from public.app_settings), 'Dana Parent', 'Mother', '919-555-0100', true,true,true,true,true,true, 'Dana Parent') $$;
create or replace function pg_temp.status(p uuid) returns text language sql security definer as $$ select status || ':' || verified_auto || ':' || coalesce(verified_by::text, '-') from public.sessions where id = p $$;
create or replace function pg_temp.mails(p_template text, p_to text) returns int language sql security definer as $$
  select count(*)::int from public.email_outbox where template = p_template and to_email = p_to $$;

do $test$
declare
  t uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); kid uuid := gen_random_uuid(); par uuid := gen_random_uuid();
  rev uuid := gen_random_uuid(); adm uuid := gen_random_uuid();
  s_kid uuid; s_par uuid; clar uuid; a uuid; b uuid; c uuid; d uuid; e uuid; r1 uuid; r2 uuid; code text; j jsonb; n int; log text := '';
  -- Noon Eastern today, so the reminder's hours never depend on when this runs.
  noon timestamptz := (((now() at time zone 'America/New_York')::date + time '12:00') at time zone 'America/New_York');
begin
  if (select auto_verify_hours from public.app_settings) is not true then raise exception 'FAIL automatic hours are off by default'; end if;
  select id into clar from public.subjects where slug = 'clarinet';
  perform pg_temp.person(t, 'v24-t@example.test', 'tutor', 'Maya Rodriguez');
  perform pg_temp.person(t2, 'v24-t2@example.test', 'tutor', 'Ben Ortiz');
  perform pg_temp.person(kid, 'v24-kid@example.test', 'family', 'Leo', 'student');
  perform pg_temp.person(par, 'v24-par@example.test', 'family', 'Pat Parent');
  perform pg_temp.person(rev, 'v24-rev@example.test', 'family', 'Rae Reviewer');
  perform pg_temp.person(adm, 'v24-adm@example.test', 'family', 'Ada Admin');
  update public.profiles set role = 'reviewer', partner_id = (select id from public.partners where is_current) where id = rev;
  update public.profiles set role = 'admin' where id = adm;
  update public.profiles set account_kind = 'student' where id = kid;
  update public.tutor_profiles set status = 'active', accepting_students = true, max_students = 6, meet_url = 'https://meet.google.com/abc-defg-hij',
    guardian_name = 'Gale', guardian_email = 'v24-tp@example.test' where user_id in (t, t2);
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels)
    select x, clar, 'advanced', 5, 'school', '{beginner,developing}' from unnest(array[t, t2]) x;
  select id into s_kid from public.students where family_id = kid;
  if s_kid is null then insert into public.students (family_id, first_name) values (kid, 'Leo') returning id into s_kid; end if;
  insert into public.students (family_id, first_name, grade) values (par, 'Zoe', 6) returning id into s_par;
  update public.students set grade = 7 where id = s_kid;
  insert into public.guardians (student_id, account_id, name, email, token_hash, token_expires_at)
    values (s_kid, kid, 'Dana Parent', 'v24-dana@example.test', 'v24hash', now() + interval '30 days');
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) select x, clar, 'developing', 1, true from unnest(array[s_kid, s_par]) x;
  perform pg_temp.consent(kid, s_kid);
  perform pg_temp.consent(par, s_par);

  -- ===== 1. One tutor per student =====
  perform pg_temp.act_as(t);
  r1 := public.tutor_request(s_kid, clar, null);
  perform pg_temp.act_as(t2);
  r2 := public.tutor_request(s_kid, clar, null);
  if (select count(*) from public.list_students_for_tutor() where student_id = s_kid) <> 1 then raise exception 'FAIL a student with no tutor is hidden'; end if;
  perform pg_temp.act_as(kid);
  if (select count(*) from public.my_offers()) <> 2 then raise exception 'FAIL two open requests'; end if;
  perform pg_temp.act_as_server();
  perform public.answer_tutor_request(r1, true);
  if pg_temp.hint_of(format('select public.answer_tutor_request(%L, true)', r2)) <> 'HAS_TUTOR' then raise exception 'FAIL a second yes makes a second match'; end if;
  perform pg_temp.act_as(kid);
  if (select count(*) from public.my_offers()) <> 0 then raise exception 'FAIL still offered another tutor after saying yes'; end if;
  perform pg_temp.act_as(t2);
  if exists (select 1 from public.list_students_for_tutor() where student_id = s_kid) then raise exception 'FAIL a matched student is still offered'; end if;
  if exists (select 1 from public.list_students_for_tutor(p_student => s_kid)) then raise exception 'FAIL a matched student opens by id'; end if;
  if pg_temp.hint_of(format('select public.tutor_request(%L, %L)', s_kid, clar)) <> 'HAS_TUTOR' then raise exception 'FAIL a matched student can be requested'; end if;
  if pg_temp.hint_of(format('select private.has_other_tutor(%L, %L)', s_kid, t2)) <> 'DENIED' then raise exception 'FAIL a user can look up matches'; end if;
  perform pg_temp.act_as(t);
  if not exists (select 1 from public.list_students_for_tutor() where student_id = s_kid) then raise exception 'FAIL my own student vanished'; end if;
  -- The program team can still add a second tutor, and then both see them.
  perform pg_temp.act_as(adm);
  perform public.admin_match(s_kid, t2, clar);
  perform pg_temp.act_as(t2);
  if not exists (select 1 from public.list_students_for_tutor() where student_id = s_kid) then raise exception 'FAIL the second tutor can''t see their student'; end if;
  execute 'reset role';
  update public.teacherships set status = 'ended', ended_at = now(), ended_by = adm where tutor_id = t2 and student_id = s_kid;
  update public.teacherships set status = 'ended', ended_at = now(), ended_by = kid where tutor_id = t and student_id = s_kid;
  perform pg_temp.act_as(t2);
  if not exists (select 1 from public.list_students_for_tutor() where student_id = s_kid) then raise exception 'FAIL available again once the match ends'; end if;
  execute 'reset role';
  delete from public.teacherships where student_id = s_kid;
  -- Past lessons with someone who no longer teaches them aren't "has a tutor".
  a := pg_temp.lesson(t, s_kid, kid, clar, interval '5 days', 'verified');
  perform pg_temp.act_as(t2);
  if (select tutor_count from public.list_students_for_tutor() where student_id = s_kid) <> 0 then raise exception 'FAIL counts a tutor who left'; end if;
  execute 'reset role';
  delete from public.sessions where id = a;
  insert into public.teacherships (tutor_id, student_id, family_id, subject_id) values (t, s_kid, kid, clar), (t, s_par, par, clar);
  log := log || 'one tutor ok; ';

  -- ===== 2. Verified the moment the student confirms, whichever side goes first =====
  a := pg_temp.lesson(t, s_kid, kid, clar, interval '2 hours');
  b := pg_temp.lesson(t, s_kid, kid, clar, interval '5 hours');
  c := pg_temp.lesson(t, s_kid, kid, clar, interval '8 hours');
  d := pg_temp.lesson(t, s_kid, kid, clar, interval '11 hours');
  perform pg_temp.act_as(t);
  if public.log_session(a, true, null, null, true) <> 'completed' then raise exception 'FAIL log'; end if;
  if pg_temp.status(a) <> 'completed:false:-' then raise exception 'FAIL counted before the student answered: %', pg_temp.status(a); end if;
  perform pg_temp.act_as(kid);
  if public.answer_attendance(a, true, true) <> 'confirmed' then raise exception 'FAIL the answer reads differently'; end if;
  if pg_temp.status(a) <> 'verified:true:-' then raise exception 'FAIL not verified on yes: %', pg_temp.status(a); end if;
  -- Answered first: nothing counts until the tutor logs it.
  perform public.answer_attendance(b, true, true);
  if pg_temp.status(b) <> 'scheduled:false:-' then raise exception 'FAIL verified before the tutor logged it: %', pg_temp.status(b); end if;
  perform pg_temp.act_as(t);
  perform public.log_session(b, true, null, null, true);
  if pg_temp.status(b) <> 'verified:true:-' then raise exception 'FAIL not verified on log: %', pg_temp.status(b); end if;
  -- "No" never counts.
  perform public.log_session(c, true, null, null, true);
  perform pg_temp.act_as_server();
  perform public.confirm_session_by_link(c, false, null);
  if pg_temp.status(c) <> 'disputed:false:-' then raise exception 'FAIL disputed: %', pg_temp.status(c); end if;
  -- Yes from the emailed link counts too.
  perform pg_temp.act_as(t);
  perform public.log_session(d, true, null, null, true);
  perform pg_temp.act_as_server();
  perform public.confirm_session_by_link(d, true, null);
  if pg_temp.status(d) <> 'verified:true:-' then raise exception 'FAIL emailed yes: %', pg_temp.status(d); end if;
  -- An admin ruling that a disputed lesson happened.
  perform pg_temp.act_as(adm);
  perform public.resolve_dispute(c, true, 'Spoke to both');
  if pg_temp.status(c) <> 'verified:true:-' then raise exception 'FAIL dispute: %', pg_temp.status(c); end if;

  -- What each page says.
  perform pg_temp.act_as(t);
  if (select sum(duration_minutes) from public.my_sessions('all', 50) where status = 'verified') <> 180 then raise exception 'FAIL hours'; end if;
  if exists (select 1 from public.my_sessions('all', 50) where status = 'verified' and verifier_org <> 'Automatic') then raise exception 'FAIL claims someone checked it'; end if;
  if (select array_agg(to_status::text || '/' || by_side order by at, ord) from (select *, row_number() over () ord from public.lesson_timeline(a)) x)
     <> array['completed/tutor', 'confirmed/family', 'verified/system'] then raise exception 'FAIL timeline'; end if;
  if not exists (select 1 from public.updates where user_id = t and kind = 'lesson_confirmed' and payload ->> 'session_id' = a::text
                 and (payload ->> 'verified')::boolean and (payload ->> 'minutes')::int = 45) then raise exception 'FAIL the tutor isn''t told it counts'; end if;
  code := public.my_verify_code('new');
  execute 'reset role';
  execute 'set local role anon';
  j := public.hours_certificate(code);
  execute 'reset role';
  if (j ->> 'minutes')::int <> 180 or j -> 'verifiers' <> '["Automatic"]'::jsonb then raise exception 'FAIL online record: %', j; end if;
  if pg_temp.hint_of('set local role authenticated') <> '' then raise exception 'FAIL role'; end if;
  if pg_temp.hint_of(format('select private.auto_verify(%L)', a)) <> 'DENIED' then raise exception 'FAIL a user can verify hours'; end if;
  execute 'reset role';
  if (public.get_public_config() -> 'stats' ->> 'verified_hours')::numeric <> (select round(sum(duration_minutes) / 60.0, 2) from public.sessions where status = 'verified') then raise exception 'FAIL public total is rounded'; end if;
  log := log || 'automatic hours ok; ';

  -- ===== 3. A person can still sign it off or reject it =====
  perform pg_temp.act_as(t);
  if pg_temp.hint_of(format('select public.review_sessions(array[%L]::uuid[], true)', a)) <> 'FORBIDDEN' then raise exception 'FAIL a tutor reviews hours'; end if;
  perform pg_temp.act_as(rev);
  if public.review_sessions(array[a], true) <> 1 or pg_temp.status(a) <> 'verified:false:' || rev then raise exception 'FAIL sign-off: %', pg_temp.status(a); end if;
  if public.review_sessions(array[a], false, 'Changed my mind') <> 0 then raise exception 'FAIL a signed-off lesson was reopened'; end if;
  if public.review_sessions(array[b], false, 'Duplicate entry') <> 1 or pg_temp.status(b) <> 'rejected:false:' || rev then raise exception 'FAIL reject: %', pg_temp.status(b); end if;
  execute 'reset role';
  if pg_temp.mails('hours_verified', 'v24-t@example.test') <> 0 then raise exception 'FAIL told twice about the same hours'; end if;
  if pg_temp.mails('hours_rejected', 'v24-t@example.test') <> 1 then raise exception 'FAIL not told about a rejection'; end if;
  if (select from_status from public.session_events where session_id = b and to_status = 'rejected') <> 'verified' then raise exception 'FAIL history'; end if;
  log := log || 'sign-off ok; ';

  -- ===== 4. Switched off, it waits for a person again =====
  update public.app_settings set auto_verify_hours = false;
  e := pg_temp.lesson(t, s_kid, kid, clar, interval '14 hours');
  perform pg_temp.act_as(t);
  perform public.log_session(e, true, null, null, true);
  perform pg_temp.act_as(kid);
  perform public.answer_attendance(e, true, true);
  if pg_temp.status(e) <> 'confirmed:false:-' then raise exception 'FAIL off: %', pg_temp.status(e); end if;
  execute 'reset role';
  update public.app_settings set auto_verify_hours = true;
  log := log || 'switch ok; ';

  -- ===== 5. "Book the next one", three days after the last lesson =====
  delete from public.sessions where tutor_id = t;
  a := pg_temp.lesson(t, s_kid, kid, clar, interval '0', 'verified');
  update public.sessions set end_at = noon, start_at = noon - interval '45 minutes' where id = a;
  b := pg_temp.lesson(t, s_par, par, clar, interval '20 days', 'completed');
  update public.sessions set end_at = noon - interval '1 hour', start_at = noon - interval '105 minutes' where id = b;
  perform private.send_rebook_reminders(noon + interval '2 days 22 hours');
  if exists (select 1 from public.email_outbox where template = 'rebook_reminder') then raise exception 'FAIL too early'; end if;
  -- 11 PM and 3 AM on day three: wait for the morning.
  perform private.send_rebook_reminders(noon + interval '3 days 11 hours');
  perform private.send_rebook_reminders(noon + interval '3 days 15 hours');
  if exists (select 1 from public.email_outbox where template = 'rebook_reminder') then raise exception 'FAIL at night'; end if;
  perform private.send_rebook_reminders(noon + interval '3 days');
  perform private.send_rebook_reminders(noon + interval '3 days 15 minutes');
  perform private.send_rebook_reminders(noon + interval '4 days');
  if pg_temp.mails('rebook_reminder', 'v24-kid@example.test') <> 1 or pg_temp.mails('rebook_reminder', 'v24-dana@example.test') <> 1 then raise exception 'FAIL the student and their parent, once each'; end if;
  if pg_temp.mails('rebook_reminder', 'v24-par@example.test') <> 1 then raise exception 'FAIL a parent''s account'; end if;
  if pg_temp.mails('rebook_reminder', 'v24-t@example.test') <> 0 then raise exception 'FAIL emailed the tutor'; end if;
  select payload into j from public.email_outbox where template = 'rebook_reminder' and to_email = 'v24-kid@example.test';
  if (j ->> 'lessons')::int <> 1 or j ->> 'other_name' <> 'Maya R.' or not (j ->> 'self')::boolean then raise exception 'FAIL payload %', j; end if;
  if (select count(*) from public.updates where user_id = kid and kind = 'rebook_reminder' and area = 'lessons') <> 1 then raise exception 'FAIL not in Updates'; end if;
  -- After the second lesson too, and it counts both.
  c := pg_temp.lesson(t, s_kid, kid, clar, interval '20 days', 'verified');
  update public.sessions set end_at = noon + interval '5 days', start_at = noon + interval '5 days' - interval '45 minutes' where id = c;
  perform private.send_rebook_reminders(noon + interval '8 days');
  if pg_temp.mails('rebook_reminder', 'v24-kid@example.test') <> 2 then raise exception 'FAIL after a second lesson'; end if;
  if not exists (select 1 from public.email_outbox where template = 'rebook_reminder' and to_email = 'v24-kid@example.test' and (payload ->> 'lessons')::int = 2) then raise exception 'FAIL lesson count'; end if;
  log := log || 'reminders ok; ';

  -- ===== 6. Who isn't reminded =====
  delete from public.email_outbox where template = 'rebook_reminder';
  delete from public.updates where kind = 'rebook_reminder';
  delete from public.sessions where tutor_id = t;
  a := pg_temp.lesson(t, s_kid, kid, clar, interval '0', 'verified');
  update public.sessions set end_at = noon, start_at = noon - interval '45 minutes' where id = a;
  -- A request waiting for an answer.
  b := pg_temp.lesson(t, s_kid, kid, clar, interval '-20 days', 'pending');
  perform private.send_rebook_reminders(noon + interval '3 days');
  update public.sessions set status = 'cancelled' where id = b;
  -- Long ago.
  perform private.send_rebook_reminders(noon + interval '11 days');
  -- The student said the tutor wasn't there.
  update public.sessions set status = 'disputed' where id = a;
  perform private.send_rebook_reminders(noon + interval '3 days');
  update public.sessions set status = 'verified' where id = a;
  -- A tutor who is paused, a match that ended, a parent who withdrew.
  update public.tutor_profiles set status = 'paused' where user_id = t;
  perform private.send_rebook_reminders(noon + interval '3 days');
  update public.tutor_profiles set status = 'active' where user_id = t;
  update public.teacherships set status = 'ended', ended_at = now() where tutor_id = t and student_id = s_kid;
  perform private.send_rebook_reminders(noon + interval '3 days');
  update public.teacherships set status = 'active', ended_at = null where tutor_id = t and student_id = s_kid;
  update public.consents set revoked_at = now() where student_id = s_kid;
  perform private.send_rebook_reminders(noon + interval '3 days');
  if exists (select 1 from public.email_outbox where template = 'rebook_reminder') then raise exception 'FAIL reminded someone it shouldn''t'; end if;
  update public.consents set revoked_at = null where student_id = s_kid;
  -- Emails off: no email to the student, one line on the site however often it runs. The parent is still asked.
  update public.profiles set email_notifications = false where id = kid;
  perform private.send_rebook_reminders(noon + interval '3 days');
  update public.updates set read_at = now() where user_id = kid;
  perform private.send_rebook_reminders(noon + interval '3 days 1 hour');
  if pg_temp.mails('rebook_reminder', 'v24-kid@example.test') <> 0 or pg_temp.mails('rebook_reminder', 'v24-dana@example.test') <> 1 then raise exception 'FAIL emails off'; end if;
  if (select count(*) from public.updates where user_id = kid and kind = 'rebook_reminder') <> 1 then raise exception 'FAIL emails off, Updates'; end if;
  if pg_get_functiondef('private.run_maintenance()'::regprocedure) !~ 'private\.send_rebook_reminders\(\)' then raise exception 'FAIL not scheduled'; end if;
  log := log || 'nobody else ok; ';

  raise exception 'ALL V24 TESTS PASSED (rolled back): %', log;
end $test$;
