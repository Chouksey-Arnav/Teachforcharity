-- Students register themselves, parents approve with one tap, tutors finish setup later.
-- Runs as real roles, including attacks that must be refused, then rolls everything back.
--   Success looks like:  ERROR: ALL V13 TESTS PASSED (rolled back): ...
do $test$
declare
  kid uuid := gen_random_uuid(); par uuid := gen_random_uuid(); tut uuid := gen_random_uuid(); old uuid := gen_random_uuid(); ad uuid := gen_random_uuid();
  clar uuid; s uuid; ps uuid; tok text; ttok text; hint text; n int; v text; log text := ''; c public.consents; i int; other uuid;
begin
  -- These tests cover families and tutors finding each other, which is off by default (the admin matches).
  update public.app_settings set self_matching = true;
  select id into clar from public.subjects where slug = 'clarinet';
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (kid, 'v13.kid@gmail.com', 'authenticated', 'authenticated', '{"role":"student","full_name":"Maya"}'),
    (old, 'v13-old@example.test', 'authenticated', 'authenticated', '{"role":"student","full_name":"Leo"}'),
    (par, 'v13-par@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Pat Parent"}'),
    (tut, 'v13-tut@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Sam Okafor"}'),
    (ad, 'v13-ad@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Ari Admin"}');
  update public.profiles set role = 'admin' where id = ad;
  if (select account_kind from public.profiles where id = kid) is distinct from 'student' then raise exception 'FAIL student kind'; end if;
  if (select account_kind from public.profiles where id = par) is distinct from 'parent' then raise exception 'FAIL parent kind'; end if;

  -- ---- Student sign-up: who can be the "parent" ----
  perform set_config('request.jwt.claims', json_build_object('sub', kid, 'role', 'authenticated')::text, true);
  set local role authenticated;
  foreach v in array array['v13.kid@gmail.com', 'v13kid+mom@gmail.com', 'V.13.Kid@googlemail.com', 'nope'] loop
    hint := null;
    begin perform public.student_start('Maya', 'Dana Lee', v); exception when others then get stacked diagnostics hint = pg_exception_hint; end;
    if hint is null or hint not in ('GUARDIAN_EMAIL_SAME', 'BAD_INPUT') then raise exception 'FAIL parent email % accepted (%)', v, hint; end if;
  end loop;
  foreach v in array array['', 'call 919-555-0100', 'maya@x.com', 'http://x.y'] loop
    hint := null;
    begin perform public.student_start(v, 'Dana Lee', 'v13-dana@example.test'); exception when others then get stacked diagnostics hint = pg_exception_hint; end;
    if hint is distinct from 'BAD_NAME' then raise exception 'FAIL first name "%" accepted (%)', v, hint; end if;
  end loop;
  perform public.student_start('Maya', 'Dana Lee', 'v13-dana@example.test');
  select id into s from public.students where family_id = kid;
  if s is null then raise exception 'FAIL no student row'; end if;
  log := log || 'student starts, own inbox refused; ';

  -- ---- Locked until approved: no data, no tutors, no self-approval ----
  begin update public.students set grade = 6 where id = s; hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'PARENT_FIRST' then raise exception 'FAIL grade saved before consent (%)', hint; end if;
  begin update public.students set goals = '{reading}' where id = s; hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'PARENT_FIRST' then raise exception 'FAIL goals saved before consent (%)', hint; end if;
  begin insert into public.student_subjects (student_id, subject_id, level, has_instrument) values (s, clar, 'beginner', true); hint := 'none';
  exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'PARENT_FIRST' then raise exception 'FAIL instrument saved before consent (%)', hint; end if;
  begin perform public.attest_guardian(); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'FORBIDDEN' then raise exception 'FAIL student attested as an adult (%)', hint; end if;
  begin perform public.sign_consent_tap(s); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'GUARDIAN_REQUIRED' then raise exception 'FAIL student signed their own consent (%)', hint; end if;
  begin insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
    values (kid, s, 'x', 'Me', 'Me', true, true, true, true, true, true, 'Me'); hint := 'none';
  exception when insufficient_privilege then hint := 'denied'; end;
  if hint <> 'denied' then raise exception 'FAIL student wrote a consent row'; end if;
  begin perform public.complete_onboarding(); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'INCOMPLETE' then raise exception 'FAIL student finished without approval (%)', hint; end if;
  select count(*) into n from public.list_tutors();
  if n <> 0 then raise exception 'FAIL unapproved student can browse % tutors', n; end if;
  log := log || 'locked until approved; ';
  reset role;

  -- ---- One tap ----
  select payload ->> 'token' into tok from public.email_outbox where to_email = 'v13-dana@example.test' and template = 'guardian_invite' order by id desc limit 1;
  if tok is null then raise exception 'FAIL parent not emailed'; end if;
  begin perform public.guardian_approve(tok, 'Dana Lee'); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'STUDENT_SIGNED_IN' then raise exception 'FAIL student approved from their own session (%)', hint; end if;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  begin perform public.guardian_approve(repeat('0', 64), 'Dana Lee'); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'INVALID_LINK' then raise exception 'FAIL bad token (%)', hint; end if;
  begin perform public.guardian_approve(tok, 'maya'); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'SAME_PERSON' then raise exception 'FAIL student name approved (%)', hint; end if;
  -- Opening the page (what a mail scanner does) must never approve anything.
  perform public.guardian_view(tok);
  reset role;
  if exists (select 1 from public.consents where student_id = s) then raise exception 'FAIL viewing the page approved'; end if;
  set local role anon;
  perform public.guardian_approve(tok, 'Dana Lee', 'UA');
  perform public.guardian_approve(tok, 'Dana Lee', 'UA'); -- a double tap is harmless
  perform public.guardian_set_phone(tok, '(919) 555-0100');
  perform public.guardian_approve(tok, 'Dana Lee', 'UA'); -- approving again keeps the phone
  reset role;
  select * into c from public.consents where student_id = s;
  if c.method <> 'one_tap' or c.signature <> 'Dana Lee' or c.user_agent <> 'UA' or c.guardian_phone is distinct from '(919) 555-0100'
     or c.version <> (select consent_version from public.app_settings) then raise exception 'FAIL consent record %', row_to_json(c); end if;
  if (select count(*) from public.consents where student_id = s) <> 1 then raise exception 'FAIL double consent'; end if;
  if not private.has_consent(s) then raise exception 'FAIL consent not active'; end if;
  if not exists (select 1 from public.email_outbox where to_email = 'v13-dana@example.test' and template = 'consent_receipt') then raise exception 'FAIL no receipt'; end if;
  log := log || 'one tap recorded; ';

  -- ---- Student finishes ----
  perform set_config('request.jwt.claims', json_build_object('sub', kid, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.student_subjects (student_id, subject_id, level, has_instrument) values (s, clar, 'beginner', true);
  begin perform public.complete_onboarding(); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'INCOMPLETE' then raise exception 'FAIL finished without a grade (%)', hint; end if;
  update public.students set grade = 6 where id = s;
  perform public.complete_onboarding();
  -- After approval the student can't quietly switch the parent.
  begin perform public.student_set_guardian('Someone Else', 'v13-else@example.test'); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'ALREADY_APPROVED' then raise exception 'FAIL parent swapped (%)', hint; end if;
  reset role;
  log := log || 'student finishes; ';

  -- ---- Nobody approves: gone after 14 days ----
  perform set_config('request.jwt.claims', json_build_object('sub', old, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.student_start('Leo', 'Kim Park', 'v13-kim@example.test');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  update public.profiles set created_at = now() - interval '15 days' where id = old;
  perform private.run_student_consent_maintenance();
  if exists (select 1 from auth.users where id = old) or exists (select 1 from public.guardians where email = 'v13-kim@example.test') then raise exception 'FAIL unapproved student kept'; end if;
  if not exists (select 1 from auth.users where id = kid) then raise exception 'FAIL approved student deleted'; end if;
  log := log || 'unapproved deleted; ';

  -- ---- One address can't be flooded through throwaway accounts ----
  for i in 1..6 loop
    other := gen_random_uuid();
    insert into auth.users (id, email, aud, role, raw_user_meta_data) values (other, 'v13-f' || i || '@example.test', 'authenticated', 'authenticated', '{"role":"student","full_name":"Bo"}');
    perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated')::text, true);
    hint := null;
    begin perform public.student_start('Bo', 'Vic Tim', 'v13-victim@example.test'); exception when others then get stacked diagnostics hint = pg_exception_hint; end;
    if i <= 5 and hint is not null then raise exception 'FAIL request % refused (%)', i, hint; end if;
    if i = 6 and hint is distinct from 'RATE_LIMIT' then raise exception 'FAIL flood allowed (%)', hint; end if;
  end loop;
  log := log || 'flood stopped; ';

  -- ---- Parent account: one tap, no phone ----
  perform set_config('request.jwt.claims', json_build_object('sub', par, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.students (family_id, first_name, grade) values (par, 'Ada', 7) returning id into ps;
  insert into public.student_subjects (student_id, subject_id, level, has_instrument) values (ps, clar, 'beginner', true);
  begin perform public.sign_consent_tap(ps); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'GUARDIAN_REQUIRED' then raise exception 'FAIL signed without the 18+ statement (%)', hint; end if;
  perform public.accept_terms('terms');
  perform public.attest_guardian();
  begin perform public.sign_consent_tap(s); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'NOT_FOUND' then raise exception 'FAIL signed for someone else''s child (%)', hint; end if;
  perform public.sign_consent_tap(ps, 'UA');
  perform public.complete_onboarding();
  reset role;
  if (select signature from public.consents where student_id = ps) <> 'Pat Parent' then raise exception 'FAIL parent signature'; end if;
  log := log || 'parent signs in one tap; ';

  -- ---- Tutor: signs up short, isn't live until free times and Meet link are in ----
  perform set_config('request.jwt.claims', json_build_object('sub', tut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.accept_terms('terms');
  update public.tutor_profiles set grade = 11, school = 'Green Level High School' where user_id = tut;
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels) values (tut, clar, 'advanced', 5, 'school', '{beginner}');
  begin perform public.sign_tutor_agreement('Sam Okafor', 'Lee Okafor', 'v13-tut+dad@example.test', ''); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'GUARDIAN_EMAIL_SAME' then raise exception 'FAIL tutor used their own inbox (%)', hint; end if;
  perform public.sign_tutor_agreement('Sam Okafor', 'Lee Okafor', 'v13-lee@example.test', '');
  perform public.complete_onboarding();
  reset role;
  select payload ->> 'token' into ttok from public.email_outbox where to_email = 'v13-lee@example.test' and template = 'tutor_guardian_request' order by id desc limit 1;
  begin perform public.tutor_guardian_approve_tap(ttok, 'Lee Okafor'); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'TUTOR_SIGNED_IN' then raise exception 'FAIL tutor approved from their own session (%)', hint; end if;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  begin perform public.tutor_guardian_approve_tap(ttok, 'Sam Okafor'); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint is distinct from 'SAME_PERSON' then raise exception 'FAIL tutor approved themselves (%)', hint; end if;
  perform public.tutor_guardian_approve_tap(ttok, 'Lee Okafor', 'UA');
  reset role;
  if not exists (select 1 from public.audit_log where action = 'tutor.guardian_approval_method' and data ->> 'method' = 'one_tap' and target_id = tut::text) then raise exception 'FAIL approval method not recorded'; end if;
  perform public.verification_apply(jsonb_build_array(jsonb_build_object('tutorId', tut, 'decision', 'verified', 'fingerprint', 'a', 'risk', 0, 'summary', 'ok')), 'event');
  if (select status from public.tutor_profiles where user_id = tut) <> 'pending' then raise exception 'FAIL tutor live without free times or a Meet link'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ad, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin perform public.admin_set_tutor_status(tut, 'active'); hint := 'none'; exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint not in ('SETUP_PENDING', 'FORBIDDEN') then raise exception 'FAIL admin made an unfinished tutor live (%)', hint; end if;
  update public.tutor_profiles set meet_url = 'https://meet.google.com/abc-defg-hij' where user_id = tut;
  perform public.verification_apply(jsonb_build_array(jsonb_build_object('tutorId', tut, 'decision', 'verified', 'fingerprint', 'b', 'risk', 0, 'summary', 'ok')), 'event');
  if (select status from public.tutor_profiles where user_id = tut) <> 'pending' then raise exception 'FAIL tutor live without free times'; end if;
  update public.tutor_profiles set availability = '{mon_afternoon}' where user_id = tut;
  perform public.verification_apply(jsonb_build_array(jsonb_build_object('tutorId', tut, 'decision', 'verified', 'fingerprint', 'c', 'risk', 0, 'summary', 'ok')), 'event');
  if (select status from public.tutor_profiles where user_id = tut) <> 'active' then raise exception 'FAIL finished tutor not live'; end if;
  log := log || 'tutor live only when ready; ';

  -- ---- Codes and Terms ----
  perform public.issue_email_code('v13-code@example.test', 'signin', 'h');
  if public.check_email_code('v13-code@example.test', 'signup', 'h') <> 'missing' then raise exception 'FAIL a sign-in code worked for sign-up'; end if;
  if public.check_email_code('v13-code@example.test', 'signin', 'h') <> 'ok' then raise exception 'FAIL sign-in code'; end if;
  perform public.sync_terms_version('2026-12-v4');
  if public.sync_terms_version('2026-10-v3') <> '2026-12-v4' then raise exception 'FAIL terms went backwards'; end if;
  if has_function_privilege('authenticated', 'public.sync_terms_version(text)', 'execute') or has_function_privilege('anon', 'public.student_start(text,text,text)', 'execute')
    then raise exception 'FAIL grants'; end if;
  log := log || 'codes and terms ok; ';

  raise exception 'ALL V13 TESTS PASSED (rolled back): %', log;
end $test$;
