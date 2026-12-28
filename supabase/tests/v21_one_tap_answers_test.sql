-- One tap to the exact question: answering a lesson request or a move from a signed link, as the tutor, the family or the
-- parent of a student with their own account. Runs as real roles, including attacks that must be refused, then rolls back.
--   Success looks like:  ERROR: ALL V21 TESTS PASSED (rolled back): ...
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
exception when others then get stacked diagnostics h = pg_exception_hint; return case when sqlstate = '42501' then '42501 ' || sqlerrm else coalesce(nullif(h, ''), sqlstate || ' ' || sqlerrm) end; end $$;
create or replace function pg_temp.want(what text, q text, expected text) returns void language plpgsql as $$
declare got text := pg_temp.hint_of(q);
begin if got not like expected then raise exception 'FAIL %: got "%", wanted "%"', what, got, expected; end if; end $$;

-- Answers with the time the page shows right now.
create or replace function pg_temp.tap(p uuid, p_side text, p_yes boolean) returns text language plpgsql as $$
declare q jsonb; r text;
begin
  perform pg_temp.act_as_server();
  q := public.lesson_question(p, p_side);
  r := public.answer_lesson_by_link(p, p_side, coalesce(q ->> 'question', 'lesson'), p_yes,
    (case when q ->> 'question' = 'move' then q ->> 'move_start_at' else q ->> 'start_at' end)::timestamptz,
    (case when q ->> 'question' = 'move' then q ->> 'move_minutes' else q ->> 'minutes' end)::int);
  return r;
end $$;

do $test$
declare
  t uuid := gen_random_uuid(); kid uuid := gen_random_uuid(); mom uuid := gen_random_uuid();
  s_kid uuid; s_mom uuid; clar uuid; a uuid; b uuid; c uuid; q jsonb; log text := ''; n int;
  d3 timestamptz := ((current_date + 3)::timestamp + time '17:00') at time zone 'America/New_York';
begin
  select id into clar from public.subjects where slug = 'clarinet';
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (t, 'v21-t@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}'),
    (kid, 'v21-kid@example.test', 'authenticated', 'authenticated', '{"role":"family","account_kind":"student","full_name":"Leo"}'),
    (mom, 'v21-mom@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Pat Parent"}');
  update public.tutor_profiles set status = 'active', accepting_students = true, max_students = 6, meet_url = 'https://meet.google.com/abc-defg-hij',
    guardian_name = 'Gale', guardian_email = 'v21-tp@example.test', session_minutes = '{30,45}', instant_book = false,
    availability = array(select d || '_' || x from unnest('{mon,tue,wed,thu,fri,sat,sun}'::text[]) d, unnest('{early_evening,evening}'::text[]) x) where user_id = t;
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels) values (t, clar, 'advanced', 5, 'school', '{beginner,developing}');
  select id into s_kid from public.students where family_id = kid;
  if s_kid is null then insert into public.students (family_id, first_name) values (kid, 'Leo') returning id into s_kid; end if;
  insert into public.students (family_id, first_name, grade) values (mom, 'Ava', 7) returning id into s_mom;
  insert into public.guardians (student_id, account_id, name, email, token_hash, token_expires_at)
    values (s_kid, kid, 'Dana Parent', 'v21-dana@example.test', 'v21hash', now() + interval '30 days');
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone,
    ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
  select f, s, (select consent_version from public.app_settings), 'Dana Parent', 'Mother', '919-555-0100', true,true,true,true,true,true, 'Dana Parent'
  from (values (kid, s_kid), (mom, s_mom)) v(f, s);
  update public.students set grade = 7 where id = s_kid;
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (s_kid, clar, 'developing', 1, true), (s_mom, clar, 'developing', 1, true);
  update public.profiles set onboarded_at = now(), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id in (t, kid, mom);
  update public.profiles set account_kind = 'student' where id = kid;
  update public.profiles set account_kind = 'parent' where id = mom;
  insert into public.teacherships (tutor_id, student_id, family_id, subject_id) values (t, s_kid, kid, clar), (t, s_mom, mom, clar);

  -- ===== 1. Only the server =====
  perform pg_temp.act_as(t);
  a := public.tutor_propose_session(s_mom, clar, d3, 30, null, 1, true);
  perform pg_temp.want('a person reads a question', format('select public.lesson_question(%L, %L)', a, 'family'), '42501%');
  perform pg_temp.want('a person answers by link', format('select public.answer_lesson_by_link(%L, %L, %L, true, %L, 30)', a, 'family', 'lesson', d3), '42501%');
  log := log || 'server only ok; ';

  -- ===== 2. The question, per side =====
  perform pg_temp.act_as_server();
  q := public.lesson_question(a, 'family');
  if q ->> 'question' <> 'lesson' or q ->> 'student_name' <> 'Ava' or (q ->> 'start_at')::timestamptz <> d3 or (q ->> 'self')::boolean then raise exception 'FAIL question: %', q; end if;
  if q::text ~* 'rodriguez|parent|@|meet.google' then raise exception 'FAIL the page leaks details: %', q; end if;
  if public.lesson_question(a, 'tutor') ->> 'question' is not null then raise exception 'FAIL the proposer is asked their own question'; end if;
  if public.lesson_question(a, 'guardian') is not null then raise exception 'FAIL a guardian link for a parent account'; end if;
  if public.lesson_question(a, 'admin') is not null or public.lesson_question(gen_random_uuid(), 'family') is not null then raise exception 'FAIL unknown side or lesson'; end if;
  perform pg_temp.want('the proposer answers', format('select public.answer_lesson_by_link(%L, %L, %L, true, %L, 30)', a, 'tutor', 'lesson', d3), 'NOT_PENDING');
  perform pg_temp.want('no such lesson', format('select public.answer_lesson_by_link(%L, %L, %L, true, %L, 30)', gen_random_uuid(), 'family', 'lesson', d3), 'NOT_FOUND');
  perform pg_temp.want('nothing chosen', format('select public.answer_lesson_by_link(%L, %L, %L, null, %L, 30)', a, 'family', 'lesson', d3), 'BAD_INPUT');
  perform pg_temp.want('null side', format('select public.answer_lesson_by_link(%L, null, %L, true, %L, 30)', a, 'lesson', d3), 'BAD_INPUT');
  log := log || 'question ok; ';

  -- ===== 3. Only the time on the screen =====
  perform pg_temp.want('an old time', format('select public.answer_lesson_by_link(%L, %L, %L, true, %L, 30)', a, 'family', 'lesson', d3 - interval '1 hour'), 'CHANGED');
  perform pg_temp.want('an old length', format('select public.answer_lesson_by_link(%L, %L, %L, true, %L, 45)', a, 'family', 'lesson', d3), 'CHANGED');
  if pg_temp.tap(a, 'family', true) <> 'scheduled' then raise exception 'FAIL confirm'; end if;
  if coalesce(current_setting('request.jwt.claims', true), '') <> '{"role":"service_role"}' then raise exception 'FAIL still acting as the family afterwards'; end if;
  -- A double tap is fine, changing your mind through an old link isn't.
  if pg_temp.tap(a, 'family', true) <> 'scheduled' then raise exception 'FAIL double tap'; end if;
  perform pg_temp.want('decline after confirming', format('select public.answer_lesson_by_link(%L, %L, %L, false, %L, 30)', a, 'family', 'lesson', d3), 'NOT_PENDING');
  execute 'reset role';
  if exists (select 1 from public.updates where user_id = mom and kind = 'session_proposed' and read_at is null) then raise exception 'FAIL still asking after the answer'; end if;
  if not exists (select 1 from public.email_outbox where to_email = 'v21-t@example.test' and template = 'session_booked' and payload ->> 'session_id' = a::text) then raise exception 'FAIL the tutor isn''t told'; end if;
  if (select count(*) from public.audit_log where action = 'lesson.answered_by_link' and target_id = a::text and data ->> 'side' = 'family') <> 1 then raise exception 'FAIL audit'; end if;
  log := log || 'confirm ok; ';

  -- ===== 4. A student with their own account: parent or student, first answer counts =====
  perform pg_temp.act_as(t);
  b := public.tutor_propose_session(s_kid, clar, d3 + interval '1 day', 30, null, 2, true);
  perform pg_temp.act_as_server();
  q := public.lesson_question(b, 'guardian');
  if q ->> 'question' <> 'lesson' or (q ->> 'weeks')::int <> 2 or not (q ->> 'self')::boolean then raise exception 'FAIL guardian question: %', q; end if;
  -- Opened from the later week, it's the same question.
  execute 'reset role';
  select id into c from public.sessions where series_id = (select series_id from public.sessions where id = b) and id <> b;
  perform pg_temp.act_as_server();
  if public.lesson_question(c, 'guardian') ->> 'id' <> b::text then raise exception 'FAIL later week'; end if;
  if pg_temp.tap(c, 'guardian', true) <> 'scheduled' then raise exception 'FAIL guardian confirms'; end if;
  execute 'reset role';
  if (select count(*) from public.sessions where id in (b, c) and status = 'scheduled') <> 2 then raise exception 'FAIL every week is booked'; end if;
  if not exists (select 1 from public.updates where user_id = kid and kind = 'session_booked' and read_at is null) then raise exception 'FAIL the student isn''t told their parent confirmed'; end if;
  perform pg_temp.act_as(kid);
  perform pg_temp.want('the student answers second', format('select public.respond_session(%L, %L)', b, 'decline'), 'NOT_PENDING');
  log := log || 'guardian confirm ok; ';

  -- ===== 5. A new time from the tutor: the parent is asked too, and can decline =====
  execute 'reset role';
  update public.sessions set status = 'cancelled' where id in (b, c);
  perform pg_temp.act_as(kid);
  b := public.request_session(s_kid, t, clar, d3 + interval '2 days', 30, null, 1);
  perform pg_temp.act_as_server();
  if public.lesson_question(b, 'guardian') ->> 'question' is not null then raise exception 'FAIL a parent is asked their own side''s request'; end if;
  if public.lesson_question(b, 'tutor') ->> 'question' <> 'lesson' then raise exception 'FAIL the tutor is asked'; end if;
  perform pg_temp.act_as(t);
  perform public.respond_session(b, 'counter', d3 + interval '2 days 30 minutes', 30, null);
  execute 'reset role';
  if (select payload ->> 'role' from public.email_outbox where to_email = 'v21-kid@example.test' and template = 'session_countered') <> 'family' then raise exception 'FAIL whose turn'; end if;
  if not exists (select 1 from public.email_outbox where to_email = 'v21-dana@example.test' and template = 'session_countered' and (payload ->> 'guardian')::boolean and payload ->> 'session_id' = b::text) then
    raise exception 'FAIL the parent isn''t asked about the new time'; end if;
  perform pg_temp.act_as_server();
  perform pg_temp.want('the time in the first email', format('select public.answer_lesson_by_link(%L, %L, %L, true, %L, 30)', b, 'guardian', 'lesson', d3 + interval '2 days'), 'CHANGED');
  if pg_temp.tap(b, 'guardian', false) <> 'declined' then raise exception 'FAIL guardian declines'; end if;
  execute 'reset role';
  if (select payload ->> 'other_name' from public.updates where user_id = kid and kind = 'session_declined' and read_at is null) <> 'Your parent' then raise exception 'FAIL the student isn''t told their parent declined'; end if;
  if (select payload ->> 'reason' from public.email_outbox where to_email = 'v21-t@example.test' and template = 'session_declined') <> 'Declined by a parent' then raise exception 'FAIL the tutor''s email'; end if;
  log := log || 'guardian decline ok; ';

  -- ===== 6. Moving a booked lesson =====
  perform pg_temp.act_as(kid);
  b := public.request_session(s_kid, t, clar, d3 + interval '3 days', 30, null, 1);
  if pg_temp.tap(b, 'tutor', true) <> 'scheduled' then raise exception 'FAIL tutor confirms'; end if;
  perform pg_temp.act_as(t);
  if public.move_lesson(b, d3 + interval '3 days 1 hour', 30, null) <> 'asked' then raise exception 'FAIL asked to move'; end if;
  execute 'reset role';
  if not exists (select 1 from public.email_outbox where to_email = 'v21-dana@example.test' and template = 'session_moved' and payload ->> 'outcome' = 'requested') then raise exception 'FAIL the parent isn''t asked about the move'; end if;
  perform pg_temp.act_as_server();
  if public.lesson_question(b, 'guardian') ->> 'question' <> 'move' or public.lesson_question(b, 'tutor') ->> 'question' is not null then raise exception 'FAIL move question'; end if;
  perform pg_temp.want('confirming the lesson isn''t agreeing to move it', format('select public.answer_lesson_by_link(%L, %L, %L, true, %L, 30)', b, 'guardian', 'lesson', d3 + interval '3 days'), 'CHANGED');
  if pg_temp.tap(b, 'guardian', true) <> 'moved' then raise exception 'FAIL move'; end if;
  if public.answer_lesson_by_link(b, 'guardian', 'move', true, d3 + interval '3 days 1 hour', 30) <> 'moved' then raise exception 'FAIL double tap on a move'; end if;
  perform pg_temp.want('keep after moving', format('select public.answer_lesson_by_link(%L, %L, %L, false, %L, 30)', b, 'guardian', 'move', d3 + interval '3 days 1 hour'), 'NOT_PENDING');
  execute 'reset role';
  if (select start_at from public.sessions where id = b) <> d3 + interval '3 days 1 hour' then raise exception 'FAIL moved to the new time'; end if;
  if not exists (select 1 from public.updates where user_id = kid and kind = 'session_moved' and payload ->> 'outcome' = 'accepted' and read_at is null) then raise exception 'FAIL the student isn''t told it moved'; end if;
  log := log || 'move ok; ';

  -- ===== 7. Out of time, before the maintenance job closes it =====
  perform pg_temp.act_as(t);
  c := public.tutor_propose_session(s_mom, clar, d3 + interval '4 days', 30, null, 1, true);
  execute 'reset role';
  perform private.notify_nudge((select x from public.sessions x where id = c), false);
  if exists (select 1 from public.email_outbox where template = 'session_nudge' and (payload ->> 'guardian')::boolean and payload ->> 'session_id' = c::text) then raise exception 'FAIL a parent account gets two reminders'; end if;
  update public.sessions set respond_by = now() - interval '1 minute' where id = c;
  perform pg_temp.act_as_server();
  q := public.lesson_question(c, 'family');
  if q ->> 'status' <> 'expired' or q ->> 'question' is not null then raise exception 'FAIL out of time: %', q; end if;
  perform pg_temp.want('too late', format('select public.answer_lesson_by_link(%L, %L, %L, true, %L, 30)', c, 'family', 'lesson', d3 + interval '4 days'), 'NOT_PENDING');

  -- ===== 8. Consent withdrawn: nothing can be booked from an old email =====
  perform pg_temp.act_as(t);
  c := public.tutor_propose_session(s_kid, clar, d3 + interval '5 days', 30, null, 1, true);
  execute 'reset role';
  perform private.notify_nudge((select x from public.sessions x where id = c), false);
  if not exists (select 1 from public.email_outbox where to_email = 'v21-dana@example.test' and template = 'session_nudge') then raise exception 'FAIL the parent''s reminder'; end if;
  update public.consents set revoked_at = now() where student_id = s_kid;
  perform pg_temp.act_as_server();
  if (public.lesson_question(c, 'guardian') ->> 'question') is not null then
    perform pg_temp.want('no consent', format('select public.answer_lesson_by_link(%L, %L, %L, true, %L, 30)', c, 'guardian', 'lesson', d3 + interval '5 days'), 'CONSENT_REQUIRED');
  end if;
  log := log || 'too late and no consent ok; ';

  raise exception 'ALL V21 TESTS PASSED (rolled back): %', log;
end $test$;
