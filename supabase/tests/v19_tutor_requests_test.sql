-- Tutors ask for a student and the student answers from an emailed link; and the notification lookup.
-- Runs as real roles, including attacks that must be refused, then rolls everything back.
--   Success looks like:  ERROR: ALL V19 TESTS PASSED (rolled back): ...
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

do $test$
declare
  t uuid[] := array(select gen_random_uuid() from generate_series(1, 7));
  f uuid[] := array(select gen_random_uuid() from generate_series(1, 14));
  st uuid[] := '{}'; s uuid; clar uuid; flute uuid; req uuid; req2 uuid; th uuid; sess uuid; j jsonb; n int; i int; log text := '';
  d3 timestamptz := ((current_date + 3)::timestamp + time '17:00') at time zone 'America/New_York';
begin
  if (select self_matching from public.app_settings) or not (select tutor_requests from public.app_settings) then raise exception 'FAIL defaults: requests on, algorithm off'; end if;
  select id into clar from public.subjects where slug = 'clarinet';
  select id into flute from public.subjects where slug = 'flute';
  for i in 1..7 loop
    insert into auth.users (id, email, aud, role, raw_user_meta_data) values (t[i], 'v19-t' || i || '@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}');
  end loop;
  -- t2 isn't approved yet; everyone else is live. t1 teaches clarinet only.
  update public.tutor_profiles set status = case when user_id = t[2] then 'pending' else 'active' end::public.tutor_status, accepting_students = true, max_students = 6,
    meet_url = 'https://meet.google.com/abc-defg-hij', guardian_name = 'Gale Guardian', guardian_email = 'v19-tparent@example.test', session_minutes = '{30,45}',
    availability = array(select d || '_' || x from unnest('{mon,tue,wed,thu,fri,sat,sun}'::text[]) d, unnest('{early_evening,evening}'::text[]) x) where user_id = any(t);
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels)
    select x, clar, 'advanced', 5, 'school', '{beginner,developing}' from unnest(t) x;
  for i in 1..14 loop
    insert into auth.users (id, email, aud, role, raw_user_meta_data) values (f[i], 'v19-f' || i || '@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Pat Parent"}');
    insert into public.students (family_id, first_name, grade, availability, preferred_minutes) values (f[i], 'Kid', 7, '{thu_evening}', 45) returning id into s;
    st := st || s;
    insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (s, case when i = 4 then flute else clar end, 'developing', 1, true);
    if i <> 3 then  -- st3's parent hasn't approved; st4 plays flute
      insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone,
        ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
      values (f[i], s, (select consent_version from public.app_settings), 'Pat Parent', 'Mother', '919-555-0100', true,true,true,true,true,true, 'Pat Parent');
    end if;
  end loop;
  update public.profiles set onboarded_at = now(), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id = any(t) or id = any(f);
  update public.profiles set account_kind = 'parent' where id = any(f);
  insert into public.instrument_waitlist (student_id, subject_id) values (st[1], clar);

  -- ===== 1. Who a tutor sees =====
  perform pg_temp.act_as(t[1]);
  if (select count(*) from public.list_students_for_tutor(null, null, 500) x where x.student_id = any(st)) <> 13 then raise exception 'FAIL an approved tutor sees every approved student'; end if;
  if exists (select 1 from public.list_students_for_tutor(null, null, 500) x where x.student_id = st[3]) then raise exception 'FAIL a student without consent is listed'; end if;
  perform pg_temp.act_as(t[2]);
  if exists (select 1 from public.list_students_for_tutor(null, null, 500)) then raise exception 'FAIL an unapproved tutor sees students'; end if;
  perform pg_temp.act_as(f[1]);
  if exists (select 1 from public.list_students_for_tutor(null, null, 500)) then raise exception 'FAIL a family sees other students'; end if;
  if exists (select 1 from public.list_tutors(array[clar])) then raise exception 'FAIL a family can browse tutors'; end if;
  log := log || 'visibility ok; ';

  -- ===== 2. Asking: refusals =====
  perform pg_temp.want('family asks', format('select public.tutor_request(%L, %L, null)', st[1], clar), 'FORBIDDEN');
  perform pg_temp.act_as(t[2]);
  perform pg_temp.want('pending tutor asks', format('select public.tutor_request(%L, %L, null)', st[1], clar), 'FORBIDDEN');
  perform pg_temp.act_as(t[1]);
  perform pg_temp.want('no consent', format('select public.tutor_request(%L, %L, null)', st[3], clar), 'NOT_FOUND');
  perform pg_temp.want('no such student', format('select public.tutor_request(%L, %L, null)', gen_random_uuid(), clar), 'NOT_FOUND');
  perform pg_temp.want('another instrument', format('select public.tutor_request(%L, %L, null)', st[4], flute), 'SUBJECT_MISMATCH');
  perform pg_temp.want('one the student does not play', format('select public.tutor_request(%L, %L, null)', st[4], clar), 'SUBJECT_MISMATCH');
  perform pg_temp.want('phone number in the note', format('select public.tutor_request(%L, %L, %L)', st[1], clar, 'text me 919-555-0123'), 'MESSAGE_BLOCKED');
  perform pg_temp.want('booking first', format('select public.tutor_propose_session(%L, %L, %L, 45, null, 1, true)', st[1], clar, d3), 'NOT_MATCHED');
  perform pg_temp.want('messaging first', format('select public.start_thread(%L, %L)', t[1], st[1]), 'NOT_FOUND');
  update public.tutor_profiles set accepting_students = false where user_id = t[1];
  perform pg_temp.want('not taking students', format('select public.tutor_request(%L, %L, null)', st[1], clar), 'TUTOR_NOT_ACCEPTING');
  update public.tutor_profiles set accepting_students = true where user_id = t[1];
  -- The tables and the answer are closed to everyone but the server.
  perform pg_temp.want('writing an offer directly', format('insert into public.tutor_offers (tutor_id, student_id, subject_id) values (%L, %L, %L)', t[1], st[1], clar), '42501%');
  log := log || 'refusals ok; ';

  -- ===== 3. Asking =====
  req := public.tutor_request(st[1], clar, '  Hi, I would love to help!  ');
  perform pg_temp.want('asking twice', format('select public.tutor_request(%L, %L, null)', st[1], clar), 'DUPLICATE');
  perform pg_temp.want('accepting for the student', format('update public.tutor_offers set status = ''accepted'' where id = %L', req), '42501%');
  perform pg_temp.want('tutor answers', format('select public.answer_tutor_request(%L, true)', req), '42501%');
  perform pg_temp.want('tutor opens the link data', format('select public.tutor_request_for_link(%L)', req), '42501%');
  execute 'reset role';
  if (select count(*) from public.email_outbox where template = 'tutor_request' and to_email = 'v19-f1@example.test' and payload ->> 'request_id' = req::text and payload ->> 'note' = 'Hi, I would love to help!') <> 1 then raise exception 'FAIL request email'; end if;
  if (select count(*) from public.updates where kind = 'tutor_request' and user_id = f[1]) <> 1 then raise exception 'FAIL request update'; end if;
  if exists (select 1 from public.teacherships where student_id = st[1]) or exists (select 1 from public.threads where student_id = st[1]) then raise exception 'FAIL asking alone connected them'; end if;
  perform pg_temp.act_as(f[1]);
  if (select array_agg(o.id) from public.my_offers() o) <> array[req] then raise exception 'FAIL family sees the request'; end if;
  perform pg_temp.want('family skips the link', format('select public.answer_tutor_request(%L, true)', req), '42501%');
  perform pg_temp.act_as(f[2]);
  if exists (select 1 from public.my_offers()) or exists (select 1 from public.tutor_offers where id = req) then raise exception 'FAIL another family sees the request'; end if;
  execute 'reset role';
  if has_function_privilege('anon', 'public.answer_tutor_request(uuid,boolean)', 'execute') or has_function_privilege('anon', 'public.tutor_request_for_link(uuid)', 'execute')
     or has_function_privilege('anon', 'public.tutor_request(uuid,uuid,text)', 'execute') or has_function_privilege('anon', 'public.push_devices_for_email(text)', 'execute') then raise exception 'FAIL anon access'; end if;
  log := log || 'asking ok; ';

  -- ===== 4. Yes, twice, then both can talk and book =====
  perform pg_temp.act_as_server();
  j := public.tutor_request_for_link(req);
  if j ->> 'state' <> 'open' or j ->> 'tutor_name' <> 'Maya R.' or (j ->> 'self')::boolean then raise exception 'FAIL link data: %', j; end if;
  if public.tutor_request_for_link(gen_random_uuid()) is not null then raise exception 'FAIL unknown request'; end if;
  perform pg_temp.want('unknown answer', format('select public.answer_tutor_request(%L, true)', gen_random_uuid()), 'NOT_FOUND');
  perform public.answer_tutor_request(req, true);
  perform public.answer_tutor_request(req, true);
  perform pg_temp.want('no after yes', format('select public.answer_tutor_request(%L, false)', req), 'ENDED');
  if public.tutor_request_for_link(req) ->> 'state' <> 'accepted' then raise exception 'FAIL state after yes'; end if;
  execute 'reset role';
  if (select count(*) from public.teacherships where tutor_id = t[1] and student_id = st[1] and status = 'active') <> 1 then raise exception 'FAIL one pair'; end if;
  if (select count(*) from public.email_outbox where template = 'match_made' and payload ->> 'by' = 'request' and to_email in ('v19-t1@example.test', 'v19-f1@example.test')) <> 2 then raise exception 'FAIL yes emails'; end if;
  if exists (select 1 from public.instrument_waitlist where student_id = st[1]) then raise exception 'FAIL still waiting'; end if;
  if exists (select 1 from public.updates where kind = 'tutor_request' and user_id = f[1] and read_at is null) then raise exception 'FAIL Home still asks for an answer'; end if;
  select id into th from public.threads where tutor_id = t[1] and student_id = st[1];
  perform pg_temp.act_as(f[1]);
  if exists (select 1 from public.my_offers()) then raise exception 'FAIL answered request still shows'; end if;
  perform public.send_message(th, null, 'Hello! We are excited to start.');
  if public.book_lesson(st[1], t[1], clar, d3, 45, null) is null then raise exception 'FAIL family could not book'; end if;
  perform pg_temp.act_as(t[1]);
  perform public.send_message(th, null, 'Great to meet you!');
  sess := public.tutor_propose_session(st[1], clar, d3 + interval '1 day', 45, null, 1, true);
  if sess is null then raise exception 'FAIL tutor could not propose'; end if;
  perform pg_temp.want('already mine', format('select public.tutor_request(%L, %L, null)', st[1], clar), 'DUPLICATE');
  perform pg_temp.act_as(f[1]);
  perform public.respond_session(sess, 'accept');
  if (select status from public.sessions where id = sess) <> 'scheduled' then raise exception 'FAIL family could not accept'; end if;
  log := log || 'yes, chat and booking ok; ';

  -- ===== 5. Not now stands for 90 days =====
  perform pg_temp.act_as(t[1]);
  req := public.tutor_request(st[2], clar, null);
  perform pg_temp.act_as_server();
  perform public.answer_tutor_request(req, false);
  perform public.answer_tutor_request(req, false);
  perform pg_temp.want('yes after no', format('select public.answer_tutor_request(%L, true)', req), 'ENDED');
  if public.tutor_request_for_link(req) ->> 'state' <> 'declined' then raise exception 'FAIL state after no'; end if;
  perform pg_temp.act_as(t[1]);
  perform pg_temp.want('asking after no', format('select public.tutor_request(%L, %L, null)', st[2], clar), 'DECLINED');
  execute 'reset role';
  update public.tutor_offers set answered_at = now() - interval '91 days', created_at = now() - interval '92 days' where id = req;
  perform pg_temp.act_as(t[1]);
  req := public.tutor_request(st[2], clar, null);

  -- ===== 6. A request nobody answers closes after 14 days, and can be sent again =====
  execute 'reset role';
  update public.tutor_offers set created_at = now() - interval '15 days' where id = req;
  perform pg_temp.act_as_server();
  if public.tutor_request_for_link(req) ->> 'state' <> 'expired' then raise exception 'FAIL not expired'; end if;
  perform pg_temp.want('answering late', format('select public.answer_tutor_request(%L, true)', req), 'ENDED');
  perform pg_temp.act_as(f[2]);
  if exists (select 1 from public.my_offers()) then raise exception 'FAIL expired request shows'; end if;
  perform pg_temp.act_as(t[1]);
  req := public.tutor_request(st[2], clar, null);
  log := log || 'not now and expiry ok; ';

  -- ===== 7. Things that change between the ask and the yes =====
  execute 'reset role';
  update public.tutor_profiles set status = 'paused' where user_id = t[1];
  perform pg_temp.act_as_server();
  if public.tutor_request_for_link(req) ->> 'state' <> 'unavailable' then raise exception 'FAIL paused tutor still offered'; end if;
  perform pg_temp.want('paused tutor', format('select public.answer_tutor_request(%L, true)', req), 'TUTOR_UNAVAILABLE');
  execute 'reset role';
  update public.tutor_profiles set status = 'active', max_students = 1 where user_id = t[1];
  perform pg_temp.act_as_server();
  perform pg_temp.want('full tutor', format('select public.answer_tutor_request(%L, true)', req), 'TUTOR_FULL');
  execute 'reset role';
  update public.tutor_profiles set max_students = 6 where user_id = t[1];
  update public.consents set revoked_at = now() where student_id = st[2];
  perform pg_temp.act_as_server();
  if public.tutor_request_for_link(req) ->> 'state' <> 'unavailable' then raise exception 'FAIL withdrawn consent still offered'; end if;
  perform pg_temp.want('withdrawn consent', format('select public.answer_tutor_request(%L, true)', req), 'CONSENT_REQUIRED');
  execute 'reset role';
  if exists (select 1 from public.teacherships where student_id = st[2]) then raise exception 'FAIL a refused yes made a pair'; end if;
  -- The program ended it: the tutor can't ask again.
  update public.teacherships set status = 'ended', ended_at = now(), ended_by = f[1] where student_id = st[1];
  perform pg_temp.act_as(t[1]);
  perform pg_temp.want('asking after the family ended it', format('select public.tutor_request(%L, %L, null)', st[1], clar), 'ENDED');
  log := log || 'changes in between ok; ';

  -- ===== 8. Limits =====
  for i in 3..7 loop
    perform pg_temp.act_as(t[i]);
    perform public.tutor_request(st[5], clar, null);
  end loop;
  perform pg_temp.act_as(t[1]);
  perform pg_temp.want('a sixth open request', format('select public.tutor_request(%L, %L, null)', st[5], clar), 'RATE_LIMIT');
  perform pg_temp.act_as(t[3]);
  for i in 6..14 loop perform public.tutor_request(st[i], clar, null); end loop;
  perform pg_temp.want('an eleventh in a day', format('select public.tutor_request(%L, %L, null)', st[1], clar), 'RATE_LIMIT');
  -- ===== 9. The switch =====
  execute 'reset role';
  update public.app_settings set tutor_requests = false;
  perform pg_temp.act_as(t[4]);
  if exists (select 1 from public.list_students_for_tutor(null, null, 500)) then raise exception 'FAIL listed with requests off'; end if;
  perform pg_temp.want('requests off', format('select public.tutor_request(%L, %L, null)', st[6], clar), 'NOT_MATCHED');
  execute 'reset role';
  update public.app_settings set tutor_requests = true;
  log := log || 'limits and switch ok; ';

  -- ===== 10. Notifications, with exactly the server key's rights =====
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (f[1], 'https://web.push.apple.com/v19', repeat('k', 87), repeat('a', 22));
  perform pg_temp.act_as_server();
  if (select count(*) from public.push_devices_for_email(' V19-F1@example.test ')) <> 1 or exists (select 1 from public.push_devices_for_email('v19-f2@example.test')) then raise exception 'FAIL device lookup'; end if;
  update public.push_subscriptions set last_sent_at = now() where user_id = f[1];
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL recording a send'; end if;
  delete from public.push_subscriptions where user_id = f[1];
  perform pg_temp.act_as(t[1]);
  perform pg_temp.want('reading other people''s devices', 'select * from public.push_devices_for_email(''v19-f1@example.test'')', '42501%');
  log := log || 'notifications ok; ';

  execute 'reset role';
  raise exception 'ALL V19 TESTS PASSED (rolled back): %', log;
end $test$;
