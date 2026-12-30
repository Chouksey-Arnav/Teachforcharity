-- The admin can write to every tutor, student and parent, and a parent's private email never reaches the child.
-- Runs as real roles, including attacks that must be refused, then rolls everything back.
--   Success looks like:  ERROR: ALL V25 TESTS PASSED (rolled back): ...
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
  adm uuid := gen_random_uuid(); tut uuid := gen_random_uuid(); tut2 uuid := gen_random_uuid(); mom uuid := gen_random_uuid(); kid uuid := gen_random_uuid(); kid2 uuid := gen_random_uuid();
  s_mom uuid; s_kid uuid; s_kid2 uuid; tok text := repeat('ab', 32); th_t uuid; th_m uuid; th_tp uuid; th_sp uuid; x uuid; q text; n int; r record; log text := '';
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (adm, 'v25-adm@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Ada Admin"}'),
    (tut, 'v25-tut@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}'),
    (tut2, 'v25-tut2@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Sam Lee"}'),
    (mom, 'v25-mom@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Pat Parent"}'),
    (kid, 'v25-kid@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Kit Kid"}'),
    (kid2, 'v25-kid2@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Kay Kid"}');
  update public.profiles set role = 'admin' where id = adm;
  update public.profiles set account_kind = 'parent' where id = mom;
  update public.profiles set account_kind = 'student' where id in (kid, kid2);
  -- Neither tutor has finished signing up. Sam hasn't given a parent's email.
  update public.tutor_profiles set guardian_name = 'Gale Guardian', guardian_email = 'v25-tparent@example.test' where user_id = tut;
  insert into public.students (family_id, first_name) values (mom, 'Mo') returning id into s_mom;
  insert into public.students (family_id, first_name) values (kid, 'Kit') returning id into s_kid;
  insert into public.students (family_id, first_name) values (kid2, 'Kay') returning id into s_kid2;
  insert into public.guardians (student_id, account_id, name, email, token_hash, token_expires_at) values
    (s_kid, kid, 'Kim Kidparent', 'v25-kparent@example.test', encode(extensions.digest(tok, 'sha256'), 'hex'), now() + interval '20 days'),
    (s_kid2, kid2, 'Kat Kidparent', 'v25-kparent2@example.test', repeat('cd', 32), now() + interval '20 days');
  insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone,
    ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
  values (kid, s_kid, (select consent_version from public.app_settings), 'Kim Kidparent', 'Mother', '919-555-0100', true,true,true,true,true,true, 'Kim Kidparent');
  delete from public.email_outbox where to_email like 'v25-%';
  delete from public.updates where user_id in (tut, tut2, mom, kid, kid2);

  -- ===== 1. Who can be written to =====
  perform pg_temp.act_as(tut);
  if pg_temp.hint_of('select * from public.admin_comms_people()') <> 'FORBIDDEN' then raise exception 'FAIL non-admin reads the directory'; end if;
  perform pg_temp.act_as(adm);
  for r in select * from (values
      ('tutors', 'tutor', tut, true), ('tutors', 'tutor', tut2, true), ('parents', 'tutor_parent', tut, true),
      ('parents', 'parent', mom, true), ('students', 'family', s_kid, true), ('students', 'family', s_kid2, false),
      ('parents', 'student_parent', s_kid, true), ('parents', 'student_parent', s_kid2, true)) v(grp, audience, id, ok) loop
    if not exists (select 1 from public.admin_comms_people() p where p.grp = r.grp and p.audience = r.audience and p.id = r.id and p.can_message = r.ok) then
      raise exception 'FAIL directory: % % %', r.grp, r.audience, r.ok; end if;
  end loop;
  if exists (select 1 from public.admin_comms_people() p where p.audience = 'tutor_parent' and p.id = tut2) then raise exception 'FAIL a parent with no email is listed'; end if;
  if exists (select 1 from public.admin_comms_people() p where p.id = adm) then raise exception 'FAIL the admin is listed'; end if;
  log := log || 'directory ok; ';

  -- ===== 2. A tutor who hasn't finished signing up reads and answers =====
  perform public.admin_message_send('tutor', tut, 'Please finish signing up');
  execute 'reset role';
  select id into th_t from public.admin_communication_threads where family_id = tut and student_id is null and not to_guardian;
  if not exists (select 1 from public.updates where user_id = tut and kind = 'message' and payload ->> 'staff_thread_id' = th_t::text) then raise exception 'FAIL the update can''t open the conversation'; end if;
  perform pg_temp.act_as(tut);
  if public.family_comms_send(th_t, 'Doing it now, thanks!') is null then raise exception 'FAIL tutor can''t answer'; end if;
  perform pg_temp.act_as(adm);
  if not exists (select 1 from public.admin_comms_threads() t where t.thread_id = th_t and t.audience = 'tutor' and t.unread_admin and t.last_body = 'Doing it now, thanks!') then raise exception 'FAIL admin sees the tutor''s answer'; end if;
  log := log || 'tutor both ways ok; ';

  -- ===== 3. A parent whose child isn't approved yet =====
  if pg_temp.hint_of(format('select public.admin_message_send(''family'', %L, ''x'')', s_mom)) <> 'NOT_FOUND' then raise exception 'FAIL consent rule changed'; end if;
  perform public.admin_message_send('parent', mom, 'Can I help you finish?');
  foreach q in array array[format('(''parent'', %L, ''x'')', kid), format('(''parent'', %L, ''x'')', tut), format('(''parent'', %L, ''x'')', adm),
      format('(''tutor'', %L, ''x'')', mom), format('(''tutor_parent'', %L, ''x'')', tut2), format('(''student_parent'', %L, ''x'')', s_mom), format('(''family'', %L, ''x'')', s_kid2)] loop
    if pg_temp.hint_of('select public.admin_message_send' || q) <> 'NOT_FOUND' then raise exception 'FAIL wrong audience accepted: %', q; end if;
  end loop;
  foreach q in array array['parent', 'tutor_parent', 'student_parent'] loop
    if pg_temp.hint_of(format('select public.admin_message_send(%L, null, ''x'')', q)) <> 'BAD_INPUT' then raise exception 'FAIL no recipient: %', q; end if;
  end loop;
  execute 'reset role';
  select id into th_m from public.admin_communication_threads where family_id = mom;
  if (select count(*) from public.email_outbox where to_email = 'v25-mom@example.test' and template = 'staff_message') <> 1 then raise exception 'FAIL parent not emailed'; end if;
  perform pg_temp.act_as(mom);
  if (select count(*) from public.family_comms_threads()) <> 1 or public.family_comms_send(th_m, 'Yes please') is null then raise exception 'FAIL parent both ways'; end if;
  if public.family_comms_send(th_m, 'Call 919-555-0199') is not null then raise exception 'FAIL phone number let through'; end if;
  perform pg_temp.act_as(adm);
  if not exists (select 1 from public.admin_comms_threads() t where t.thread_id = th_m and t.audience = 'parent' and t.unread_admin) then raise exception 'FAIL admin list parent'; end if;
  if public.admin_message_send('thread', th_m, 'On it') <> 1 then raise exception 'FAIL admin replies to a parent'; end if;
  log := log || 'parent account ok; ';

  -- ===== 4. Parents with no account: emailed, and private from the child =====
  perform public.admin_message_send('tutor_parent', tut, 'Private note about Maya');
  perform public.admin_message_send('student_parent', s_kid, 'Private note about Kit');
  perform public.admin_message_send('student_parent', s_kid2, 'Please approve Kay');
  perform public.admin_message_send('family', s_kid, 'Hello Kit');
  execute 'reset role';
  select id into th_tp from public.admin_communication_threads where family_id = tut and to_guardian;
  select id into th_sp from public.admin_communication_threads where student_id = s_kid and to_guardian;
  if th_tp is null or th_sp is null or th_tp = th_t then raise exception 'FAIL parent conversation isn''t separate'; end if;
  if (select count(*) from public.email_outbox where template = 'staff_message' and payload ->> 'direct' = 'true' and payload ->> 'body' like 'P%'
        and to_email in ('v25-tparent@example.test', 'v25-kparent@example.test', 'v25-kparent2@example.test')) <> 3 then raise exception 'FAIL parents not emailed'; end if;
  if exists (select 1 from public.email_outbox where to_email in ('v25-tut@example.test', 'v25-kid@example.test', 'v25-kid2@example.test') and payload::text like '%Pr%vate note%') then raise exception 'FAIL private note emailed to the child'; end if;
  if exists (select 1 from public.updates where user_id in (tut, kid, kid2) and payload ->> 'staff_thread_id' in (th_tp::text, th_sp::text)) then raise exception 'FAIL the child was told'; end if;
  foreach x in array array[tut, kid] loop
    perform pg_temp.act_as(x);
    if exists (select 1 from public.family_comms_threads() t where t.thread_id in (th_tp, th_sp)) then raise exception 'FAIL the child sees the parent''s conversation'; end if;
    foreach q in array array[th_tp, th_sp] loop
      if pg_temp.hint_of(format('select * from public.family_comms_messages(%L)', q)) <> 'NOT_FOUND' then raise exception 'FAIL the child reads the parent''s conversation'; end if;
      if pg_temp.hint_of(format('select public.family_comms_send(%L, ''hi'')', q)) <> 'NOT_FOUND' then raise exception 'FAIL the child writes as the parent'; end if;
      perform public.family_comms_mark_read(q::uuid);
    end loop;
    if has_table_privilege('authenticated', 'public.admin_communication_messages', 'select') or has_table_privilege('authenticated', 'public.admin_communication_threads', 'select') then raise exception 'FAIL direct table read'; end if;
  end loop;
  execute 'reset role';
  if exists (select 1 from public.admin_communication_threads where id in (th_tp, th_sp) and family_read_at is not null) then raise exception 'FAIL the child marked it read'; end if;
  perform pg_temp.act_as(adm);
  if not exists (select 1 from public.admin_comms_thread(th_tp) t where t.audience = 'tutor_parent' and t.family_name = 'Gale Guardian' and t.student_name = 'Maya Rodriguez' and t.can_reply and t.contact = 'v25-tparent@example.test') then raise exception 'FAIL admin thread tutor parent'; end if;
  if not exists (select 1 from public.admin_comms_threads() t where t.thread_id = th_sp and t.audience = 'student_parent' and t.family_name = 'Kim Kidparent' and t.student_name = 'Kit') then raise exception 'FAIL admin list student parent'; end if;
  if public.admin_message_send('thread', th_sp, 'One more thing') <> 1 then raise exception 'FAIL follow-up to a parent'; end if;
  if not exists (select 1 from public.guardian_comms(tok) g where g.body = 'Private note about Kit') then raise exception 'FAIL the parent''s own page misses it'; end if;
  log := log || 'parents by email ok, child never sees it; ';

  -- ===== 5. Everyone still means who it says, and old functions still work =====
  n := public.admin_message_send('tutors', null, 'To all tutors');
  n := public.admin_message_send('families', null, 'To all families');
  if public.admin_comms_send(s_kid, false, 'Old path') <> 1 then raise exception 'FAIL old send'; end if;
  execute 'reset role';
  if exists (select 1 from public.admin_communication_messages where thread_id in (th_tp, th_sp, th_m) and body like 'To all%') then raise exception 'FAIL a broadcast reached a parent conversation'; end if;
  if (select count(*) from public.admin_communication_threads where family_id = kid) <> 2 then raise exception 'FAIL duplicate conversations'; end if;
  -- A parent's email that's gone closes the conversation instead of sending nowhere.
  update public.tutor_profiles set guardian_email = null where user_id = tut;
  perform pg_temp.act_as(adm);
  if pg_temp.hint_of(format('select public.admin_message_send(''thread'', %L, ''x'')', th_tp)) <> 'NOT_FOUND' or (select can_reply from public.admin_comms_thread(th_tp)) then raise exception 'FAIL wrote to a missing address'; end if;
  execute 'reset role';
  if has_function_privilege('anon', 'public.admin_comms_people()', 'execute') or has_function_privilege('anon', 'public.admin_comms_threads(int,int)', 'execute')
     or has_function_privilege('anon', 'public.admin_comms_thread(uuid)', 'execute') then raise exception 'FAIL anon access'; end if;
  log := log || 'broadcasts and access ok';
  raise exception 'ALL V25 TESTS PASSED (rolled back): %', log;
end $test$;
