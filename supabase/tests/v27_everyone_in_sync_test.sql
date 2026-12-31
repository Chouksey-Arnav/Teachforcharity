-- Everyone hears about every change: moves, cancellations, reminders, calendars, a student's own parent, and people who leave.
-- Checks everything and lists all that failed, then rolls back.
--   Success looks like:  ERROR: ALL V27 TESTS PASSED (rolled back): ...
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
exception when others then get stacked diagnostics h = pg_exception_hint; return coalesce(nullif(h, ''), sqlstate || ' ' || sqlerrm); end $$;
create or replace function pg_temp.mails(p_to text, p_template text, p_session uuid default null) returns int language sql security definer as $$
  select count(*)::int from public.email_outbox where to_email = p_to and template = p_template and (p_session is null or payload ->> 'session_id' = p_session::text)
$$;
create temp table bad (what text);
create or replace function pg_temp.ok(what text, good boolean) returns void language plpgsql security definer as $$
begin if good is not true then insert into pg_temp.bad values (what); end if; end $$;

do $test$
declare
  t uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); t3 uuid := gen_random_uuid(); boss uuid := gen_random_uuid();
  kid uuid := gen_random_uuid(); mom uuid := gen_random_uuid(); dad uuid := gen_random_uuid(); u uuid;
  s_kid uuid; s_mom uuid; s_dad uuid; clar uuid; a uuid; b uuid; c uuid; m uuid; n int; h text; j jsonb;
  d3 timestamptz := ((current_date + 3)::timestamp + time '17:00') at time zone 'America/New_York';
  d4 timestamptz := ((current_date + 4)::timestamp + time '17:00') at time zone 'America/New_York';
  d6 timestamptz := ((current_date + 6)::timestamp + time '17:00') at time zone 'America/New_York';
  d7 timestamptz := ((current_date + 7)::timestamp + time '17:00') at time zone 'America/New_York';
begin
  select id into clar from public.subjects where slug = 'clarinet';
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (t, 'v27-t@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}'),
    (t2, 'v27-t2@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Sam Lee"}'),
    (t3, 'v27-t3@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Ana Diaz"}'),
    (kid, 'v27-kid@example.test', 'authenticated', 'authenticated', '{"role":"family","account_kind":"student","full_name":"Leo"}'),
    (mom, 'v27-mom@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Pat Parent"}'),
    (dad, 'v27-dad@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Dan Parent"}');
  update public.tutor_profiles set status = 'active', accepting_students = true, max_students = 6, meet_url = 'https://meet.google.com/abc-defg-hij',
    guardian_name = 'Gale', guardian_email = 'v27-tp@example.test', session_minutes = '{30,45}', guardian_approved_at = now(), instant_book = true,
    availability = array(select d || '_' || x from unnest('{mon,tue,wed,thu,fri,sat,sun}'::text[]) d, unnest('{early_evening,evening}'::text[]) x) where user_id in (t, t2, t3);
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels)
    select x, clar, 'advanced', 5, 'school', '{beginner,developing}' from unnest(array[t, t2, t3]) x;
  select id into s_kid from public.students where family_id = kid;
  if s_kid is null then insert into public.students (family_id, first_name) values (kid, 'Leo') returning id into s_kid; end if;
  insert into public.students (family_id, first_name, grade) values (mom, 'Ava', 7) returning id into s_mom;
  insert into public.students (family_id, first_name, grade) values (dad, 'Max', 7) returning id into s_dad;
  insert into public.guardians (student_id, account_id, name, email, token_hash, token_expires_at)
    values (s_kid, kid, 'Dana Parent', 'v27-dana@example.test', 'v27hash', now() + interval '30 days');
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone,
    ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
  select f, s, (select consent_version from public.app_settings), 'Dana Parent', 'Mother', '919-555-0100', true,true,true,true,true,true, 'Dana Parent'
  from (values (kid, s_kid), (mom, s_mom), (dad, s_dad)) v(f, s);
  update public.students set grade = 7 where id = s_kid;
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument)
    select x, clar, 'developing', 1, true from unnest(array[s_kid, s_mom, s_dad]) x;
  update public.profiles set onboarded_at = now(), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id in (t, t2, t3, kid, mom, dad);
  update public.profiles set account_kind = 'student' where id = kid;
  update public.profiles set account_kind = 'parent' where id in (mom, dad);
  insert into public.teacherships (tutor_id, student_id, family_id, subject_id) values (t, s_kid, kid, clar), (t, s_mom, mom, clar), (t2, s_dad, dad, clar);

  -- ===== 1. A lesson moved back to a time it had before is still news =====
  perform pg_temp.act_as(mom);
  j := public.book_lesson(s_mom, t, clar, d3, 30, null); a := (j ->> 'id')::uuid;
  perform pg_temp.ok('booked at once in an open time', (j ->> 'booked')::boolean);
  perform public.move_lesson(a, d4); perform public.move_lesson(a, d3); perform public.move_lesson(a, d4);
  execute 'reset role';
  perform pg_temp.ok('tutor told of all 3 moves, got ' || pg_temp.mails('v27-t@example.test', 'session_moved', a), pg_temp.mails('v27-t@example.test', 'session_moved', a) = 3);
  perform pg_temp.ok('the mover gets an updated invite each time', (select count(*) from public.email_outbox where to_email = 'v27-mom@example.test'
    and template = 'session_moved' and payload ->> 'outcome' = 'moved' and payload ->> 'role' = 'family' and (payload ->> 'start_iso')::timestamptz in (d3, d4)) = 3);
  perform pg_temp.ok('the mover''s own copy isn''t unread', not exists (select 1 from public.updates where user_id = mom and kind = 'session_moved' and read_at is null));

  -- ===== 2. Accepting a move accepts the time on the screen =====
  perform pg_temp.act_as(t);
  perform public.move_lesson(a, d6);
  perform pg_temp.act_as(mom);
  h := pg_temp.hint_of(format('select public.answer_move(p_session => %L, p_accept => true, p_start => %L, p_minutes => 30)', a, d7));
  perform pg_temp.ok('stale move refused, got ' || h, h = 'CHANGED');
  h := pg_temp.hint_of(format('select public.answer_move(p_session => %L, p_accept => true, p_start => %L, p_minutes => 45)', a, d6));
  perform pg_temp.ok('stale length refused, got ' || h, h = 'CHANGED');
  h := pg_temp.hint_of(format('select public.answer_move(p_session => %L, p_accept => true, p_start => %L, p_minutes => 30)', a, d6));
  perform pg_temp.ok('the shown time is accepted, got ' || h, h = '');
  execute 'reset role';
  perform pg_temp.ok('the lesson moved', (select start_at from public.sessions where id = a) = d6);
  perform pg_temp.ok('who asked hears it was accepted', exists (select 1 from public.email_outbox where to_email = 'v27-t@example.test' and payload ->> 'outcome' = 'accepted'));
  perform pg_temp.ok('who said yes gets the new invite', exists (select 1 from public.email_outbox where to_email = 'v27-mom@example.test'
    and template = 'session_moved' and payload ->> 'outcome' = 'moved' and (payload ->> 'start_iso')::timestamptz = d6));

  -- ===== 3. Accepting a request, too. Older pages that don't send the time still work =====
  perform pg_temp.act_as(t);
  b := public.tutor_propose_session(s_mom, clar, d7, 30, null, 1, true);
  perform pg_temp.act_as(mom);
  h := pg_temp.hint_of(format('select public.respond_session(%L, ''accept'', %L, 30)', b, d7 + interval '1 hour'));
  perform pg_temp.ok('stale request refused, got ' || h, h = 'CHANGED');
  h := pg_temp.hint_of(format('select public.respond_session(%L, ''accept'')', b));
  perform pg_temp.ok('no time sent still accepts, got ' || h, h = '');

  -- ===== 4. Cancelling: calendars can drop it =====
  perform public.cancel_session(b, 'Sick');
  execute 'reset role';
  select payload into j from public.email_outbox where to_email = 'v27-t@example.test' and template = 'session_cancelled' and payload ->> 'session_id' = b::text;
  perform pg_temp.ok('the cancellation has the event to remove', (j -> 'dates' -> 0 ->> 'session_id') = b::text and (j -> 'dates' -> 0 ->> 'start_iso')::timestamptz = d7);
  perform pg_temp.act_as(t);
  c := public.tutor_propose_session(s_mom, clar, d7, 30, null, 1, true);
  perform public.cancel_session(c);
  execute 'reset role';
  select payload into j from public.email_outbox where to_email = 'v27-mom@example.test' and template = 'session_cancelled' and payload ->> 'session_id' = c::text;
  perform pg_temp.ok('a request that was never booked has no event to remove', j is not null and coalesce(jsonb_array_length(j -> 'dates'), 0) = 0);

  -- ===== 5. A student's own parent hears about moves and cancellations =====
  perform pg_temp.act_as(kid);
  c := (public.book_lesson(s_kid, t, clar, d3, 30, null) ->> 'id')::uuid;
  perform public.move_lesson(c, d4 + interval '2 hours');
  execute 'reset role';
  perform pg_temp.ok('parent told of the move', exists (select 1 from public.email_outbox where to_email = 'v27-dana@example.test'
    and template = 'session_moved' and payload ->> 'outcome' = 'moved' and (payload ->> 'guardian')::boolean and (payload ->> 'start_iso')::timestamptz = d4 + interval '2 hours'));
  perform pg_temp.act_as(t);
  perform public.move_lesson(c, d7);
  -- The parent says yes from their link: the student hears once, unread.
  perform pg_temp.act_as_server();
  perform public.answer_lesson_by_link(c, 'guardian', 'move', true, d7, 30);
  execute 'reset role';
  perform pg_temp.ok('parent gets the invite for the accepted move', exists (select 1 from public.email_outbox where to_email = 'v27-dana@example.test'
    and template = 'session_moved' and (payload ->> 'start_iso')::timestamptz = d7));
  select count(*), count(*) filter (where read_at is null) into n, h from public.updates where user_id = kid and kind = 'session_moved'
    and payload ->> 'when' = private.fmt_when(d7) and payload ->> 'outcome' in ('moved', 'accepted');
  perform pg_temp.ok(format('student hears of the parent''s yes once, unread (got %s, %s unread)', n, h), n = 1 and h = '1');
  perform pg_temp.act_as(t);
  perform public.cancel_session(c, 'Concert');
  execute 'reset role';
  perform pg_temp.ok('parent told of the cancellation', exists (select 1 from public.email_outbox where to_email = 'v27-dana@example.test'
    and template = 'session_cancelled' and (payload ->> 'guardian')::boolean and payload -> 'dates' -> 0 ->> 'session_id' = c::text));
  perform pg_temp.ok('a parent with their own account has no guardian copy', not exists (select 1 from public.email_outbox where to_email = 'v27-mom@example.test' and payload ? 'guardian'));

  -- ===== 6. A reminder for the time it's really at =====
  -- (Triggers off: updated_at has to be in the past.)
  set local session_replication_role = replica;
  update public.sessions set start_at = date_trunc('hour', now()) + interval '20 hours', end_at = date_trunc('hour', now()) + interval '20 hours 30 minutes', updated_at = now() - interval '5 days' where id = a;
  set local session_replication_role = origin;
  -- It was already reminded about, for the time before the move.
  insert into public.email_outbox (to_email, template, payload, dedupe_key, status, created_at, sent_at) values
    ('v27-t@example.test', 'session_reminder', jsonb_build_object('session_id', a), 'session_reminder:tutor:' || a, 'sent', now() - interval '3 days', now() - interval '3 days'),
    ('v27-mom@example.test', 'session_reminder', jsonb_build_object('session_id', a), 'session_reminder:family:' || a, 'sent', now() - interval '3 days', now() - interval '3 days');
  perform private.run_maintenance(); perform private.run_maintenance();
  perform pg_temp.ok('tutor reminded once more after the move, got ' || pg_temp.mails('v27-t@example.test', 'session_reminder', a), pg_temp.mails('v27-t@example.test', 'session_reminder', a) = 2);
  perform pg_temp.ok('family reminded once more after the move', pg_temp.mails('v27-mom@example.test', 'session_reminder', a) = 2);
  -- One sent just before this change went live, for the time it's still at, isn't repeated.
  delete from public.email_outbox where template = 'session_reminder' and payload ->> 'session_id' = a::text;
  insert into public.email_outbox (to_email, template, payload, dedupe_key, status, created_at) values
    ('v27-t@example.test', 'session_reminder', jsonb_build_object('session_id', a), 'session_reminder:tutor:' || a, 'sent', now() - interval '1 hour'),
    ('v27-mom@example.test', 'session_reminder', jsonb_build_object('session_id', a), 'session_reminder:family:' || a, 'sent', now() - interval '1 hour');
  perform private.run_maintenance();
  perform pg_temp.ok('no second reminder for the same time', pg_temp.mails('v27-t@example.test', 'session_reminder', a) = 1 and pg_temp.mails('v27-mom@example.test', 'session_reminder', a) = 1);

  -- ===== 7. Stopping lessons together: the parent hears, and the calendar can drop them =====
  perform pg_temp.act_as(kid);
  c := (public.book_lesson(s_kid, t, clar, d6 + interval '1 hour', 30, null) ->> 'id')::uuid;
  perform public.set_teachership((select id from public.teacherships where tutor_id = t and student_id = s_kid), 'end', null);
  execute 'reset role';
  perform pg_temp.ok('parent told lessons stopped', pg_temp.mails('v27-dana@example.test', 'teachership_ended') = 1);
  perform pg_temp.ok('tutor''s calendar can drop them', exists (select 1 from public.email_outbox where to_email = 'v27-t@example.test'
    and template = 'teachership_ended' and payload -> 'dates' -> 0 ->> 'session_id' = c::text));

  -- ===== 8. A removed tutor doesn't keep their students =====
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values (boss, 'v27-boss@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Boss"}');
  update public.profiles set role = 'admin' where id = boss;
  perform pg_temp.act_as(dad);
  c := (public.book_lesson(s_dad, t2, clar, d3, 30, null) ->> 'id')::uuid;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', boss, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.admin_set_tutor_status(t2, 'paused', 'Away');
  perform pg_temp.ok('a pause keeps the match', exists (select 1 from public.teacherships where tutor_id = t2 and status = 'active'));
  perform public.admin_set_tutor_status(t2, 'removed', 'Left');
  perform pg_temp.ok('removing ends the match', not exists (select 1 from public.teacherships where tutor_id = t2 and status = 'active'));
  perform pg_temp.ok('the family hears it ended', pg_temp.mails('v27-dad@example.test', 'teachership_ended') = 1);
  perform pg_temp.ok('the reason stays private', not exists (select 1 from public.email_outbox where to_email = 'v27-dad@example.test' and payload::text like '%Left%'));
  perform pg_temp.ok('the student can have a new tutor', not private.has_other_tutor(s_dad, t3));

  -- ===== 9. Deleting an account tells whoever was expecting a lesson =====
  insert into public.teacherships (tutor_id, student_id, family_id, subject_id) values (t3, s_dad, dad, clar), (t3, s_kid, kid, clar);
  perform pg_temp.act_as(dad);
  c := (public.book_lesson(s_dad, t3, clar, d4, 30, null) ->> 'id')::uuid;
  perform pg_temp.act_as(kid);
  m := (public.book_lesson(s_kid, t3, clar, d6, 30, null) ->> 'id')::uuid;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', boss, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform pg_temp.ok('no history: deleted', public.admin_erase_account(dad, 'Asked') = 'deleted');
  perform pg_temp.ok('tutor told the deleted family''s lesson is off', exists (select 1 from public.email_outbox where to_email = 'v27-t3@example.test'
    and template = 'session_cancelled' and payload -> 'dates' -> 0 ->> 'session_id' = c::text));
  -- With history the row stays (scrubbed), and so must not the match.
  set local session_replication_role = replica;
  insert into public.sessions (tutor_id, student_id, family_id, subject_id, start_at, end_at, duration_minutes, status, proposed_by)
    values (t3, s_kid, kid, clar, now() - interval '9 days', now() - interval '9 days' + interval '30 minutes', 30, 'verified', 'family');
  set local session_replication_role = origin;
  perform pg_temp.ok('history: scrubbed', public.admin_erase_account(t3, 'Asked') = 'scrubbed');
  perform pg_temp.ok('student told the erased tutor''s lesson is off', pg_temp.mails('v27-kid@example.test', 'session_cancelled', m) = 1);
  perform pg_temp.ok('an erased tutor keeps no match', not exists (select 1 from public.teacherships where tutor_id = t3 and status = 'active'));
  -- A family with history.
  insert into public.teacherships (tutor_id, student_id, family_id, subject_id) values (t, s_kid, kid, clar)
    on conflict (tutor_id, student_id) where status = 'active' do nothing;
  perform pg_temp.act_as(kid);
  m := (public.book_lesson(s_kid, t, clar, d3 + interval '1 hour', 30, null) ->> 'id')::uuid;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', boss, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform pg_temp.ok('family with history: scrubbed', public.admin_erase_account(kid, 'Asked') = 'scrubbed');
  perform pg_temp.ok('tutor told the erased family''s lesson is off', pg_temp.mails('v27-t@example.test', 'session_cancelled', m) = 1);
  perform pg_temp.ok('an erased family uses no seat', not exists (select 1 from public.teacherships where family_id = kid and status = 'active'));
  perform pg_temp.ok('the erased family isn''t emailed about it', not exists (select 1 from public.email_outbox where to_email like 'erased+%'));

  if exists (select 1 from bad) then
    raise exception 'V27 FAILED: %', (select string_agg(what, E'\n  - ') from bad);
  end if;
  raise exception 'ALL V27 TESTS PASSED (rolled back): moves, accepts, cancellations, parents, reminders, endings, erasures';
end $test$;
