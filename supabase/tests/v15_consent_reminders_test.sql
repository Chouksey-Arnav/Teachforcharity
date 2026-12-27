-- v15: the parent of a waiting student is reminded from day 1 until someone answers (the student's own reminders: v18).
-- Raises at the end, so everything ROLLS BACK.
--   Success looks like:  ERROR: ALL V15 TESTS PASSED (rolled back): ...
create or replace function pg_temp.new_student(p_mail text, p_age interval, p_guardian text) returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid(); s uuid;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values (u, p_mail, 'authenticated', 'authenticated', '{"role":"family","account_kind":"student","full_name":"Leo"}');
  update public.profiles set created_at = now() - p_age, account_kind = 'student' where id = u;
  insert into public.students (family_id, first_name) values (u, 'Leo') returning id into s;
  if p_guardian is not null then
    insert into public.guardians (student_id, account_id, name, email, token_hash, token_expires_at, last_invited_at)
    values (s, u, 'Pat Parent', p_guardian, 'old:' || u, now() + interval '20 days', now() - p_age);
  end if;
  return u;
end $$;
create or replace function pg_temp.mails(p_to text, p_template text) returns int language sql as $$
  select count(*)::int from public.email_outbox where to_email = p_to and template = p_template
$$;

do $test$
declare
  u uuid; d int; noon timestamptz := (date_trunc('day', now() at time zone 'America/New_York') + interval '12 hours') at time zone 'America/New_York';
  p jsonb; tok text; log text := '';
begin
  -- Only in the daytime (Eastern).
  perform pg_temp.new_student('v15-a@example.test', interval '25 hours', 'v15-pa@example.test');
  perform private.send_consent_reminders(noon - interval '9 hours');
  if pg_temp.mails('v15-pa@example.test', 'guardian_invite') <> 0 then raise exception 'FAIL sent at 3 AM'; end if;
  update public.profiles set created_at = noon - interval '25 hours' where email = 'v15-a@example.test';
  update public.guardians set last_invited_at = noon - interval '25 hours' where email = 'v15-pa@example.test';

  -- Day 1: the parent is emailed, once, however often the job runs.
  perform private.send_consent_reminders(noon);
  perform private.send_consent_reminders(noon + interval '15 minutes');
  if pg_temp.mails('v15-a@example.test', 'student_consent_reminder') <> 0 then raise exception 'FAIL the student gets a second copy'; end if;
  if pg_temp.mails('v15-pa@example.test', 'guardian_invite') <> 1 then raise exception 'FAIL parent day 1'; end if;
  -- The parent's email carries a link that works.
  select payload into p from public.email_outbox where to_email = 'v15-pa@example.test';
  tok := p->>'token';
  if (private.guardian_by_token(tok)).email is distinct from 'v15-pa@example.test' or not (p->>'reminder')::boolean then raise exception 'FAIL parent link'; end if;
  -- Reminders don't use up the student's own "send it again" tries.
  if (select invite_count from public.guardians where email = 'v15-pa@example.test') <> 1 then raise exception 'FAIL invite_count changed'; end if;
  log := log || 'day 1 ok; ';

  -- Every other day until the account is deleted on day 14: 1, 3, 5, 7, 9, 11, 13.
  for d in 2..13 loop perform private.send_consent_reminders(noon + make_interval(days => d - 1)); end loop;
  if pg_temp.mails('v15-pa@example.test', 'guardian_invite') <> 7 then
    raise exception 'FAIL cadence %', pg_temp.mails('v15-pa@example.test', 'guardian_invite');
  end if;
  log := log || 'cadence ok; ';

  -- Not before a full day; and a parent just emailed by the student isn't emailed twice.
  perform pg_temp.new_student('v15-b@example.test', interval '0', 'v15-pb@example.test');
  update public.profiles set created_at = noon - interval '23 hours' where email = 'v15-b@example.test';
  perform private.send_consent_reminders(noon);
  if pg_temp.mails('v15-pb@example.test', 'guardian_invite') <> 0 then raise exception 'FAIL too early'; end if;
  update public.profiles set created_at = noon - interval '30 hours' where email = 'v15-b@example.test';
  update public.guardians set last_invited_at = noon - interval '1 hour' where email = 'v15-pb@example.test';
  perform private.send_consent_reminders(noon);
  if pg_temp.mails('v15-pb@example.test', 'guardian_invite') <> 0 then raise exception 'FAIL just resent'; end if;

  -- Never gave a parent's email.
  perform pg_temp.new_student('v15-c@example.test', interval '0', null);
  update public.profiles set created_at = noon - interval '30 hours' where email = 'v15-c@example.test';
  -- Approved, then withdrawn: neither is chased.
  u := pg_temp.new_student('v15-d@example.test', interval '0', 'v15-pd@example.test');
  update public.profiles set created_at = noon - interval '30 hours' where id = u;
  update public.guardians set last_invited_at = noon - interval '30 hours' where email = 'v15-pd@example.test';
  perform public.guardian_approve(private.issue_guardian_token((select id from public.guardians where account_id = u)), 'Pat Parent');
  update public.consents set revoked_at = now() where family_id = u;
  perform private.send_consent_reminders(noon);
  if pg_temp.mails('v15-pd@example.test', 'guardian_invite') <> 0 then raise exception 'FAIL chased after an answer'; end if;
  log := log || 'who ok; ';

  -- The 15-minute job runs it, and the day-14 deletion still happens.
  if pg_get_functiondef('private.run_student_consent_maintenance()'::regprocedure) not like '%send_consent_reminders()%' then raise exception 'FAIL not scheduled'; end if;
  update public.profiles set created_at = now() - interval '15 days' where email = 'v15-c@example.test';
  perform private.run_student_consent_maintenance();
  if exists (select 1 from public.profiles where email = 'v15-c@example.test') then raise exception 'FAIL not deleted on day 14'; end if;
  log := log || 'maintenance ok';
  raise exception 'ALL V15 TESTS PASSED (rolled back): %', log;
end $test$;
