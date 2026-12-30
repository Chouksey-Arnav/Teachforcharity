-- The admin does the matching: the board, matching, ending a match, approvals and program messages to tutors.
-- Runs as real roles, including attacks that must be refused, then rolls everything back.
--   Success looks like:  ERROR: ALL V17 TESTS PASSED (rolled back): ...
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

do $test$
declare
  adm uuid := gen_random_uuid(); t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); tp uuid := gen_random_uuid();
  f uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  st uuid[] := '{}'; s uuid; clar uuid; flute uuid; pair uuid; pair2 uuid; th uuid; sess uuid; staff uuid; j jsonb; n int; q text; log text := '';
  d3 timestamptz := ((current_date + 3)::timestamp + time '17:00') at time zone 'America/New_York';
begin
  if (select self_matching from public.app_settings) then raise exception 'FAIL self-matching is on by default'; end if;
  update public.app_settings set tutor_requests = false;  -- v19 covers tutors asking for students
  select id into clar from public.subjects where slug = 'clarinet';
  select id into flute from public.subjects where slug = 'flute';
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (adm, 'v17-adm@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Ada Admin"}'),
    (t1, 'v17-t1@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}'),
    (t2, 'v17-t2@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Sam Lee"}'),
    (tp, 'v17-tp@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Pen Ding"}');
  update public.profiles set role = 'admin' where id = adm;
  update public.tutor_profiles set status = 'active', meet_url = 'https://meet.google.com/abc-defg-hij', max_students = 1, guardian_name = 'Gale Guardian', guardian_email = 'v17-tparent@example.test',
    session_minutes = '{30,45}', availability = array(select d || '_' || x from unnest('{mon,tue,wed,thu,fri,sat,sun}'::text[]) d, unnest('{early_evening,evening}'::text[]) x)
  where user_id in (t1, t2);
  update public.tutor_profiles set guardian_name = 'Gale Guardian', guardian_email = 'v17-pparent@example.test' where user_id = tp;
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels)
    select x, clar, 'advanced', 5, 'school', '{beginner,developing}' from unnest(array[t1, t2, tp]) x;
  update public.profiles set onboarded_at = now(), messaging_terms_version = (select messaging_terms_version from public.app_settings) where id in (t1, t2, tp) or id = any(f);
  for i in 1..3 loop
    insert into auth.users (id, email, aud, role, raw_user_meta_data) values (f[i], 'v17-f' || i || '@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Pat Parent"}');
    insert into public.students (family_id, first_name, grade, availability, preferred_minutes) values (f[i], 'Kid' || i, 7, '{thu_evening}', 45) returning id into s;
    st := st || s;
    insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (s, clar, 'developing', 1, true);
    if i < 3 then  -- Kid3 has no consent
      insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone,
        ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
      values (f[i], s, (select consent_version from public.app_settings), 'Pat Parent', 'Mother', '919-555-0100', true,true,true,true,true,true, 'Pat Parent');
    end if;
  end loop;
  update public.profiles set onboarded_at = now(), account_kind = 'parent', messaging_terms_version = (select messaging_terms_version from public.app_settings) where id = any(f);
  insert into public.student_subjects (student_id, subject_id, level, years_playing, has_instrument) values (st[1], flute, 'beginner', 0, true);
  insert into public.instrument_waitlist (student_id, subject_id) values (st[1], clar);

  -- ===== 1. The algorithm is off: nobody finds or books anyone alone =====
  perform pg_temp.act_as(f[1]);
  if exists (select 1 from public.list_tutors(array[clar])) then raise exception 'FAIL family can browse tutors'; end if;
  q := pg_temp.hint_of(format('select public.book_lesson(%L, %L, %L, %L, 45, null)', st[1], t1, clar, d3));
  if q <> 'NOT_MATCHED' then raise exception 'FAIL unmatched booking: %', q; end if;
  q := pg_temp.hint_of(format('select public.start_thread(%L, %L)', t1, st[1]));
  if q <> 'NOT_MATCHED' then raise exception 'FAIL unmatched message: %', q; end if;
  perform pg_temp.act_as(t1);
  if exists (select 1 from public.list_students_for_tutor()) then raise exception 'FAIL tutor can browse students'; end if;
  q := pg_temp.hint_of(format('select public.tutor_offer(%L, %L, null)', st[1], clar));
  if q <> 'NOT_MATCHED' then raise exception 'FAIL offer: %', q; end if;
  q := pg_temp.hint_of(format('select public.tutor_propose_session(%L, %L, %L, 45, null, 1, true)', st[1], clar, d3));
  if q <> 'NOT_MATCHED' then raise exception 'FAIL proposal: %', q; end if;
  execute 'reset role';
  perform private.notify_waitlist(t1);
  if not exists (select 1 from public.instrument_waitlist where student_id = st[1])
     or exists (select 1 from public.email_outbox where template = 'waitlist_match' and to_email like 'v17-%') then raise exception 'FAIL waitlist emailed families to go and pick'; end if;
  log := log || 'algorithm off ok; ';

  -- ===== 2. Only an admin can use any of it =====
  foreach s in array array[f[1], t1] loop
    perform pg_temp.act_as(s);
    foreach q in array array['select public.admin_match_board()', format('select public.admin_match(%L, %L, %L)', st[1], t1, clar),
      format('select public.admin_unmatch(%L, %L)', gen_random_uuid(), 'x'), format('select public.admin_remind_tutor_parent(%L)', tp),
      'select public.admin_message_send(''tutors'', null, ''hi'')'] loop
      if pg_temp.hint_of(q) <> 'FORBIDDEN' then raise exception 'FAIL non-admin allowed: %', q; end if;
    end loop;
    if pg_temp.hint_of('select private.comms_deliver(null, null, null, false)') not like '42501%' then raise exception 'FAIL private helper callable'; end if;
  end loop;
  execute 'reset role';
  if has_function_privilege('anon', 'public.admin_match(uuid,uuid,uuid)', 'execute') then raise exception 'FAIL anon can call admin_match'; end if;
  log := log || 'admins only ok; ';

  -- ===== 3. The board =====
  perform pg_temp.act_as(adm);
  j := public.admin_match_board();
  if (select count(*) from jsonb_array_elements(j -> 'students') x where x ->> 'id' = any(st::text[])) <> 3 then raise exception 'FAIL board students'; end if;
  if (select x ->> 'consent' from jsonb_array_elements(j -> 'students') x where x ->> 'id' = st[3]::text) <> 'false' then raise exception 'FAIL board consent'; end if;
  if exists (select 1 from jsonb_array_elements(j -> 'students') x, jsonb_array_elements(x -> 'subjects') y where x ->> 'id' = st[1]::text and (y ->> 'covered')::boolean) then raise exception 'FAIL covered early'; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'tutors') x where x ->> 'id' = tp::text and x ->> 'status' = 'pending' and x ->> 'parent_approved' = 'false') then raise exception 'FAIL board tutor'; end if;

  -- ===== 4. Matching: refusals, then the real thing =====
  if pg_temp.hint_of(format('select public.admin_match(%L, %L, %L)', st[3], t1, clar)) <> 'CONSENT_REQUIRED' then raise exception 'FAIL matched without consent'; end if;
  if pg_temp.hint_of(format('select public.admin_match(%L, %L, %L)', st[1], tp, clar)) <> 'TUTOR_UNAVAILABLE' then raise exception 'FAIL matched unapproved tutor'; end if;
  if pg_temp.hint_of(format('select public.admin_match(%L, %L, %L)', st[1], t1, flute)) <> 'SUBJECT_MISMATCH' then raise exception 'FAIL matched wrong instrument'; end if;
  if pg_temp.hint_of(format('select public.admin_set_tutor_status(%L, ''active'', null)', tp)) = '' then raise exception 'FAIL approved a tutor without their parent'; end if;
  pair := public.admin_match(st[1], t1, clar);
  if pg_temp.hint_of(format('select public.admin_match(%L, %L, %L)', st[1], t1, clar)) <> 'DUPLICATE' then raise exception 'FAIL double match'; end if;
  if pg_temp.hint_of(format('select public.admin_match(%L, %L, %L)', st[2], t1, clar)) <> 'TUTOR_FULL' then raise exception 'FAIL over the tutor''s limit'; end if;
  j := public.admin_match_board();
  if not exists (select 1 from jsonb_array_elements(j -> 'pairs') x where x ->> 'id' = pair::text)
     or not exists (select 1 from jsonb_array_elements(j -> 'students') x, jsonb_array_elements(x -> 'subjects') y where x ->> 'id' = st[1]::text and y ->> 'id' = clar::text and (y ->> 'covered')::boolean)
     or exists (select 1 from jsonb_array_elements(j -> 'students') x, jsonb_array_elements(x -> 'subjects') y where x ->> 'id' = st[1]::text and y ->> 'id' = flute::text and (y ->> 'covered')::boolean)
  then raise exception 'FAIL board after match'; end if;
  execute 'reset role';
  if (select count(*) from public.email_outbox where template = 'match_made' and to_email in ('v17-t1@example.test', 'v17-f1@example.test')) <> 2 then raise exception 'FAIL match emails'; end if;
  if (select count(*) from public.updates where kind = 'match_made' and user_id in (t1, f[1])) <> 2 then raise exception 'FAIL match updates'; end if;
  if exists (select 1 from public.instrument_waitlist where student_id = st[1]) then raise exception 'FAIL still on the waitlist'; end if;
  log := log || 'matching ok; ';

  -- ===== 5. A matched pair can see each other, talk and book =====
  select id into th from public.threads where tutor_id = t1 and student_id = st[1];
  perform pg_temp.act_as(f[1]);
  if (select array_agg(tutor_id) from public.list_tutors(array[clar])) <> array[t1] then raise exception 'FAIL family sees exactly their tutor'; end if;
  perform public.send_message(th, null, 'Hello! We are excited to start.');
  j := public.book_lesson(st[1], t1, clar, d3, 45, null);
  if j is null then raise exception 'FAIL matched family could not book'; end if;
  if pg_temp.hint_of(format('select public.book_lesson(%L, %L, %L, %L, 45, null)', st[1], t2, clar, d3 + interval '1 day')) <> 'NOT_MATCHED' then raise exception 'FAIL booked another tutor'; end if;
  perform pg_temp.act_as(t1);
  if (select count(*) from public.list_students_for_tutor()) <> 1 then raise exception 'FAIL tutor sees exactly their student'; end if;
  if not exists (select 1 from public.my_students()) then raise exception 'FAIL roster empty after a match'; end if;
  execute 'reset role';
  log := log || 'pair works ok; ';

  -- ===== 6. Ending a match =====
  perform pg_temp.act_as(adm);
  if pg_temp.hint_of(format('select public.admin_unmatch(%L, '' '')', pair)) <> 'REASON_REQUIRED' then raise exception 'FAIL no reason needed'; end if;
  n := public.admin_unmatch(pair, 'Private reason');
  if n <> 1 then raise exception 'FAIL cancelled % lessons', n; end if;
  if pg_temp.hint_of(format('select public.admin_unmatch(%L, ''again'')', pair)) <> 'ENDED' then raise exception 'FAIL ended twice'; end if;
  pair2 := public.admin_match(st[2], t1, clar);   -- the seat is free again
  execute 'reset role';
  if exists (select 1 from public.sessions where student_id = st[1] and status in ('pending', 'scheduled')) then raise exception 'FAIL lesson still booked'; end if;
  if (select count(*) from public.email_outbox where template = 'teachership_ended' and to_email like 'v17-%') <> 2
     or exists (select 1 from public.email_outbox where payload::text like '%Private reason%') then raise exception 'FAIL end emails'; end if;
  perform pg_temp.act_as(f[1]);
  if pg_temp.hint_of(format('select public.send_message(%L, null, ''Still there?'')', th)) <> 'NOT_MATCHED' then raise exception 'FAIL messaged after the match ended'; end if;
  if pg_temp.hint_of(format('select public.book_lesson(%L, %L, %L, %L, 45, null)', st[1], t1, clar, d3)) <> 'NOT_MATCHED' then raise exception 'FAIL booked after the match ended'; end if;
  execute 'reset role';
  log := log || 'unmatch ok; ';

  -- ===== 7. Chasing a tutor's parent =====
  update public.tutor_profiles set guardian_last_invited_at = now() - interval '2 days', guardian_invite_count = 2 where user_id = tp;
  delete from public.email_outbox where to_email = 'v17-pparent@example.test';
  perform pg_temp.act_as(adm);
  perform public.admin_remind_tutor_parent(tp);
  if pg_temp.hint_of(format('select public.admin_remind_tutor_parent(%L)', tp)) <> 'RATE_LIMIT' then raise exception 'FAIL parent can be spammed'; end if;
  if pg_temp.hint_of(format('select public.admin_remind_tutor_parent(%L)', t1)) <> 'BAD_INPUT' then raise exception 'FAIL reminded an approved tutor''s parent'; end if;
  execute 'reset role';
  if (select count(*) from public.email_outbox where to_email = 'v17-pparent@example.test' and template = 'tutor_guardian_request') <> 1 then raise exception 'FAIL reminder email'; end if;
  if (select guardian_invite_count from public.tutor_profiles where user_id = tp) <> 2 then raise exception 'FAIL reminder used the tutor''s resends'; end if;
  log := log || 'approvals ok; ';

  -- ===== 8. Program messages =====
  perform pg_temp.act_as(adm);
  if public.admin_message_send('tutor', t1, 'Hello Maya') <> 1 then raise exception 'FAIL message a tutor'; end if;
  if public.admin_message_send('tutor', t1, 'Second note') <> 1 then raise exception 'FAIL message a tutor twice'; end if;
  if public.admin_message_send('family', st[1], 'Hello family') <> 1 then raise exception 'FAIL message a family'; end if;
  if pg_temp.hint_of(format('select public.admin_message_send(''family'', %L, ''x'')', st[3])) <> 'NOT_FOUND' then raise exception 'FAIL messaged an unapproved family'; end if;
  if pg_temp.hint_of('select public.admin_message_send(''tutor'', null, ''x'')') <> 'BAD_INPUT' then raise exception 'FAIL null recipient became a broadcast'; end if;
  if pg_temp.hint_of(format('select public.admin_message_send(''tutors'', %L, ''x'')', t1)) <> 'BAD_INPUT' then raise exception 'FAIL broadcast with a recipient'; end if;
  if pg_temp.hint_of(format('select public.admin_message_send(''tutor'', %L, repeat(''x'', 801))', t1)) <> 'BAD_INPUT' then raise exception 'FAIL long message'; end if;
  execute 'reset role';
  select id into staff from public.admin_communication_threads where family_id = t1 and student_id is null;
  if (select count(*) from public.email_outbox where template = 'staff_message' and to_email = 'v17-t1@example.test') <> 1 then raise exception 'FAIL one email per 10 minutes'; end if;
  if exists (select 1 from public.email_outbox where template = 'staff_message' and to_email = 'v17-t1@example.test' and payload::text like '%Hello Maya%') then raise exception 'FAIL message text in the tutor''s email'; end if;
  if (select count(*) from public.email_outbox where template = 'staff_message' and to_email = 'v17-tparent@example.test') <> 2 then raise exception 'FAIL parent copies'; end if;
  perform pg_temp.act_as(t1);
  if (select count(*) from public.family_comms_threads()) <> 1 or (select count(*) from public.family_comms_messages(staff)) <> 2 then raise exception 'FAIL tutor can''t read'; end if;
  if public.family_comms_send(staff, 'Thanks, happy to help!') is null then raise exception 'FAIL tutor can''t answer'; end if;
  if public.family_comms_send(staff, 'Call me on 919-555-0199') is not null then raise exception 'FAIL phone number let through'; end if;
  perform public.family_comms_mark_read(staff);
  perform pg_temp.act_as(t2);
  if pg_temp.hint_of(format('select * from public.family_comms_messages(%L)', staff)) <> 'NOT_FOUND' then raise exception 'FAIL another tutor read it'; end if;
  if pg_temp.hint_of(format('select public.family_comms_send(%L, ''hi'')', staff)) <> 'NOT_FOUND' then raise exception 'FAIL another tutor wrote in it'; end if;
  perform pg_temp.act_as(adm);
  if not exists (select 1 from public.admin_comms_threads() where thread_id = staff and student_id is null and unread_admin) then raise exception 'FAIL admin list'; end if;
  if not exists (select 1 from public.admin_comms_thread(staff) where can_reply) then raise exception 'FAIL admin thread'; end if;
  if public.admin_message_send('thread', staff, 'Great') <> 1 then raise exception 'FAIL reply'; end if;
  if public.admin_message_send('tutors', null, 'To all tutors') < 3 then raise exception 'FAIL all tutors'; end if;
  if public.admin_message_send('families', null, 'To all families') < 2 then raise exception 'FAIL all families'; end if;
  execute 'reset role';
  if exists (select 1 from public.admin_communication_messages m join public.admin_communication_threads x on x.id = m.thread_id where x.student_id = st[3]) then raise exception 'FAIL broadcast reached an unapproved family'; end if;
  update public.tutor_profiles set status = 'removed' where user_id = t1;
  perform pg_temp.act_as(t1);
  if pg_temp.hint_of(format('select public.family_comms_send(%L, ''hi'')', staff)) <> 'NOT_FOUND' then raise exception 'FAIL removed tutor can write'; end if;
  execute 'reset role';
  log := log || 'program messages ok; ';

  -- ===== 9. One line brings the algorithm back =====
  update public.app_settings set self_matching = true;
  perform pg_temp.act_as(f[1]);
  if not exists (select 1 from public.list_tutors(array[clar]) where tutor_id = t2) then raise exception 'FAIL switch back on: browse'; end if;
  if public.book_lesson(st[1], t2, clar, d3, 45, null) is null then raise exception 'FAIL switch back on: book'; end if;
  execute 'reset role';
  log := log || 'switch back on ok';

  raise exception 'ALL V17 TESTS PASSED (rolled back): %', log;
end $test$;
