-- v18: a student or tutor waiting for a parent is told to go and ask: 1 and 5 hours in, daily for a week, then days 9, 11 and 13.
-- Raises at the end, so everything ROLLS BACK.
--   Success looks like:  ERROR: ALL V18 TESTS PASSED (rolled back): ...
create or replace function pg_temp.new_student(p_mail text, p_at timestamptz, p_guardian text) returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid(); s uuid;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values (u, p_mail, 'authenticated', 'authenticated', '{"role":"family","account_kind":"student","full_name":"Leo"}');
  update public.profiles set created_at = p_at, account_kind = 'student' where id = u;
  insert into public.students (family_id, first_name) values (u, 'Leo') returning id into s;
  if p_guardian is not null then
    insert into public.guardians (student_id, account_id, name, email, token_hash, token_expires_at, last_invited_at)
    values (s, u, 'Pat Parent', p_guardian, 'old:' || u, p_at + interval '30 days', p_at);
  end if;
  return u;
end $$;
create or replace function pg_temp.new_tutor(p_mail text, p_guardian text, p_at timestamptz) returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values (u, p_mail, 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}');
  update public.tutor_profiles set guardian_name = 'Pat Parent', guardian_email = p_guardian where user_id = u;
  update public.tutor_profiles set guardian_last_invited_at = p_at, guardian_invite_count = 1 where user_id = u;
  update public.profiles set onboarded_at = p_at where id = u;
  return u;
end $$;
create or replace function pg_temp.nudges(p_to text) returns int language sql as $$
  select count(*)::int from public.email_outbox where to_email = p_to and template in ('student_consent_reminder', 'tutor_guardian_reminder')
$$;
-- The 15-minute job, from one time to another.
create or replace function pg_temp.run(p_from timestamptz, p_to timestamptz) returns void language plpgsql as $$
declare t timestamptz := p_from;
begin
  while t <= p_to loop
    perform private.send_consent_reminders(t);
    perform private.send_tutor_guardian_reminders(t);
    perform private.send_approval_nudges(t);
    t := t + interval '15 minutes';
  end loop;
end $$;

do $test$
declare
  day0 timestamptz := date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York';
  noon timestamptz := (date_trunc('day', now() at time zone 'America/New_York') + interval '12 hours') at time zone 'America/New_York';
  s uuid; t uuid; u uuid; p jsonb; tok text; log text := '';
begin
  -- Nobody already in this database gets in the way.
  update public.tutor_profiles set status = 'paused' where status = 'pending';

  -- The 12 times.
  if private.nudge_slot('59 minutes') <> 0 or private.nudge_slot('1 hour') <> 1 or private.nudge_slot('5 hours') <> 2 or private.nudge_slot('1 day') <> 3
     or private.nudge_slot('7 days') <> 9 or private.nudge_slot('8 days') <> 9 or private.nudge_slot('9 days') <> 10 or private.nudge_slot('90 days') <> 12 then raise exception 'FAIL slots'; end if;

  -- Signed up at noon: 1 PM and 5 PM, once each.
  s := pg_temp.new_student('v18-s@example.test', noon, 'v18-ps@example.test');
  t := pg_temp.new_tutor('v18-t@example.test', 'v18-pt@example.test', noon);
  perform pg_temp.run(noon, noon + interval '45 minutes');
  if pg_temp.nudges('v18-s@example.test') + pg_temp.nudges('v18-t@example.test') <> 0 then raise exception 'FAIL too early'; end if;
  perform pg_temp.run(noon + interval '1 hour', noon + interval '4 hours 45 minutes');
  if pg_temp.nudges('v18-s@example.test') <> 1 or pg_temp.nudges('v18-t@example.test') <> 1 then raise exception 'FAIL hour 1'; end if;
  select payload into p from public.email_outbox where to_email = 'v18-s@example.test' and template = 'student_consent_reminder';
  if p->>'guardian_email' <> 'v18-ps@example.test' or p->>'guardian_first' <> 'Pat' or (p->>'days_left')::int <> 14 or (p->>'resent')::boolean then raise exception 'FAIL student payload %', p; end if;
  if p ? 'token' then raise exception 'FAIL the approval link leaked to the student'; end if;
  select payload into p from public.email_outbox where to_email = 'v18-t@example.test' and template = 'tutor_guardian_reminder';
  if (p->>'reminders_left')::int <> 11 or (p->>'resent')::boolean or p ? 'token' then raise exception 'FAIL tutor payload %', p; end if;
  -- The parent isn't chased on day 0.
  if exists (select 1 from public.email_outbox where to_email in ('v18-ps@example.test', 'v18-pt@example.test')) then raise exception 'FAIL parent emailed on day 0'; end if;
  perform pg_temp.run(noon + interval '5 hours', noon + interval '23 hours 45 minutes');
  if pg_temp.nudges('v18-s@example.test') <> 2 or pg_temp.nudges('v18-t@example.test') <> 2 then raise exception 'FAIL hour 5'; end if;
  log := log || 'day 0 ok; ';

  -- Day 1: the parent's reminder goes first, and an hour later the student hears that it did.
  perform pg_temp.run(noon + interval '1 day', noon + interval '1 day 45 minutes');
  if pg_temp.nudges('v18-s@example.test') <> 2 then raise exception 'FAIL nudged right after the parent was emailed'; end if;
  perform pg_temp.run(noon + interval '1 day 1 hour', noon + interval '1 day 2 hours');
  if pg_temp.nudges('v18-s@example.test') <> 3 or pg_temp.nudges('v18-t@example.test') <> 3 then raise exception 'FAIL day 1'; end if;
  if (select count(*) from public.email_outbox where to_email in ('v18-s@example.test', 'v18-t@example.test') and (payload->>'resent')::boolean) <> 2 then raise exception 'FAIL did not say it was sent again'; end if;
  -- The whole run: 12 reminders for each, 7 to each parent, then silence.
  perform pg_temp.run(noon + interval '1 day 2 hours', noon + interval '13 days 23 hours');
  if pg_temp.nudges('v18-s@example.test') <> 12 or pg_temp.nudges('v18-t@example.test') <> 12 then raise exception 'FAIL total % %', pg_temp.nudges('v18-s@example.test'), pg_temp.nudges('v18-t@example.test'); end if;
  if (select count(*) from public.email_outbox where to_email = 'v18-ps@example.test') <> 7 or (select count(*) from public.email_outbox where to_email = 'v18-pt@example.test') <> 7 then raise exception 'FAIL the parents'' schedule changed'; end if;
  if (select min((payload->>'reminders_left')::int) from public.email_outbox where to_email = 'v18-t@example.test') <> 0 then raise exception 'FAIL last one not marked'; end if;
  perform private.send_approval_nudges(noon + interval '20 days');
  if pg_temp.nudges('v18-t@example.test') <> 12 then raise exception 'FAIL never stops'; end if;
  log := log || 'cadence ok; ';

  -- Signed up at 7:30 PM: 8:30 PM, nothing overnight, one in the morning. At 11 PM: one in the morning, not two.
  perform pg_temp.new_student('v18-eve@example.test', day0 + interval '19 hours 30 minutes', 'v18-peve@example.test');
  perform pg_temp.new_student('v18-late@example.test', day0 + interval '23 hours', 'v18-plate@example.test');
  perform pg_temp.run(day0 + interval '19 hours 30 minutes', day0 + interval '20 hours 45 minutes');
  if pg_temp.nudges('v18-eve@example.test') <> 1 then raise exception 'FAIL evening'; end if;
  perform pg_temp.run(day0 + interval '21 hours', day0 + interval '32 hours 45 minutes');
  if pg_temp.nudges('v18-eve@example.test') <> 1 or pg_temp.nudges('v18-late@example.test') <> 0 then raise exception 'FAIL sent at night'; end if;
  perform pg_temp.run(day0 + interval '33 hours', day0 + interval '36 hours');
  if pg_temp.nudges('v18-eve@example.test') <> 2 or pg_temp.nudges('v18-late@example.test') <> 1 then raise exception 'FAIL morning'; end if;
  -- Signed up at 7 AM: 9 AM, then not again until 3 hours have passed.
  perform pg_temp.new_student('v18-early@example.test', day0 + interval '7 hours', 'v18-pearly@example.test');
  perform pg_temp.run(day0 + interval '9 hours', day0 + interval '11 hours 45 minutes');
  if pg_temp.nudges('v18-early@example.test') <> 1 then raise exception 'FAIL bunched up'; end if;
  perform pg_temp.run(day0 + interval '12 hours', day0 + interval '13 hours');
  if pg_temp.nudges('v18-early@example.test') <> 2 then raise exception 'FAIL second one lost'; end if;
  log := log || 'nights ok; ';

  -- Sent again 50 minutes in: the reminder waits an hour from then.
  u := pg_temp.new_student('v18-again@example.test', noon, 'v18-pagain@example.test');
  perform private.send_approval_nudges(noon + interval '15 minutes');
  update public.guardians set last_invited_at = noon + interval '50 minutes' where account_id = u;
  perform private.send_approval_nudges(noon + interval '1 hour');
  if pg_temp.nudges('v18-again@example.test') <> 0 then raise exception 'FAIL nudged just after a resend'; end if;
  perform private.send_approval_nudges(noon + interval '2 hours');
  if pg_temp.nudges('v18-again@example.test') <> 1 then raise exception 'FAIL resend cancelled the reminder'; end if;
  -- A different parent on day 3 starts again: an hour later, and it isn't called a resend.
  update public.guardians set email = 'v18-other@example.test', last_invited_at = noon + interval '3 days' where account_id = u;
  perform private.send_approval_nudges(noon + interval '3 days 45 minutes');
  perform private.send_approval_nudges(noon + interval '3 days 1 hour');
  select payload into p from public.email_outbox where to_email = 'v18-again@example.test' order by created_at desc, (payload->>'days_left')::int limit 1;
  if pg_temp.nudges('v18-again@example.test') <> 2 or p->>'guardian_email' <> 'v18-other@example.test' or (p->>'resent')::boolean or (p->>'days_left')::int <> 11 then raise exception 'FAIL new address %', p; end if;
  log := log || 'resend ok; ';

  -- No parent's email yet: told to add one.
  perform pg_temp.new_student('v18-none@example.test', noon, null);
  perform private.send_approval_nudges(noon + interval '1 hour');
  if pg_temp.nudges('v18-none@example.test') <> 1 then raise exception 'FAIL no parent given'; end if;
  -- Approved, or approved and withdrawn: left alone. The same for tutors.
  u := pg_temp.new_student('v18-yes@example.test', noon, 'v18-pyes@example.test');
  perform public.guardian_approve(private.issue_guardian_token((select id from public.guardians where account_id = u)), 'Pat Parent');
  u := pg_temp.new_student('v18-no@example.test', noon, 'v18-pno@example.test');
  perform public.guardian_approve(private.issue_guardian_token((select id from public.guardians where account_id = u)), 'Pat Parent');
  update public.consents set revoked_at = now() where family_id = u;
  u := pg_temp.new_tutor('v18-tyes@example.test', 'v18-ptyes@example.test', noon);
  perform public.tutor_guardian_approve_tap(private.issue_tutor_guardian_token(u), 'Pat Parent');
  u := pg_temp.new_tutor('v18-tno@example.test', 'v18-ptno@example.test', noon);
  tok := private.issue_tutor_guardian_token(u);
  perform public.tutor_guardian_approve_tap(tok, 'Pat Parent');
  perform public.tutor_guardian_withdraw(tok);
  u := pg_temp.new_tutor('v18-tun@example.test', 'v18-ptun@example.test', noon);
  update public.profiles set onboarded_at = null where id = u;
  update public.guardians set last_invited_at = noon where email in ('v18-pyes@example.test', 'v18-pno@example.test');
  update public.tutor_profiles set guardian_last_invited_at = noon where guardian_email in ('v18-ptyes@example.test', 'v18-ptno@example.test');
  perform private.send_approval_nudges(noon + interval '2 hours');
  if (select sum(pg_temp.nudges('v18-' || w || '@example.test')) from unnest(array['yes', 'no', 'tyes', 'tno', 'tun']) w) <> 0 then raise exception 'FAIL reminded someone it should not'; end if;
  log := log || 'who ok; ';

  if has_table_privilege('authenticated', 'private.approval_nudges', 'select') or has_function_privilege('authenticated', 'private.send_approval_nudges(timestamptz)', 'execute') then raise exception 'FAIL open to users'; end if;
  if pg_get_functiondef('private.run_maintenance()'::regprocedure) not like '%send_approval_nudges()%' then raise exception 'FAIL not scheduled'; end if;
  perform private.run_maintenance();
  -- Deleting the account deletes its row.
  delete from auth.users where id = t;
  if exists (select 1 from private.approval_nudges where user_id = t) then raise exception 'FAIL row left behind'; end if;
  log := log || 'scheduled ok';
  raise exception 'ALL V18 TESTS PASSED (rolled back): %', log;
end $test$;
