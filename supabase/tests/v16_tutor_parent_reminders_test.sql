-- v16: a tutor waiting for a parent, and that parent, are reminded a day after the last email, then every other day, 7 times at most.
-- Raises at the end, so everything ROLLS BACK.
--   Success looks like:  ERROR: ALL V16 TESTS PASSED (rolled back): ...
create or replace function pg_temp.new_tutor(p_mail text, p_guardian text, p_onboarded timestamptz, p_invited timestamptz) returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data)
  values (u, p_mail, 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}');
  update public.tutor_profiles set guardian_name = 'Pat Parent', guardian_email = p_guardian where user_id = u;
  update public.tutor_profiles set guardian_last_invited_at = p_invited, guardian_invite_count = 1 where user_id = u;
  update public.profiles set onboarded_at = p_onboarded where id = u;
  return u;
end $$;
create or replace function pg_temp.mails(p_to text, p_template text) returns int language sql as $$
  select count(*)::int from public.email_outbox where to_email = p_to and template = p_template
$$;

do $test$
declare
  noon timestamptz := (date_trunc('day', now() at time zone 'America/New_York') + interval '12 hours') at time zone 'America/New_York';
  u uuid; u2 uuid; d int; p jsonb; tok text; log text := '';
begin
  -- Nobody already in this database gets in the way.
  update public.tutor_profiles set guardian_reminder_count = 7;

  -- Not at night, and not within a day of the first email.
  u := pg_temp.new_tutor('v16-a@example.test', 'v16-pa@example.test', noon - interval '25 hours', noon - interval '25 hours');
  perform private.send_tutor_guardian_reminders(noon + interval '15 hours');
  if pg_temp.mails('v16-a@example.test', 'tutor_guardian_reminder') <> 0 then raise exception 'FAIL sent at 3 AM'; end if;
  perform private.send_tutor_guardian_reminders(noon - interval '2 hours');
  if pg_temp.mails('v16-a@example.test', 'tutor_guardian_reminder') <> 0 then raise exception 'FAIL sent before a day passed'; end if;

  -- A day later both hear once, however often the job runs.
  perform private.send_tutor_guardian_reminders(noon);
  perform private.send_tutor_guardian_reminders(noon + interval '15 minutes');
  if pg_temp.mails('v16-a@example.test', 'tutor_guardian_reminder') <> 1 or pg_temp.mails('v16-pa@example.test', 'tutor_guardian_request') <> 1 then raise exception 'FAIL first reminder'; end if;
  select payload into p from public.email_outbox where to_email = 'v16-pa@example.test';
  tok := p->>'token';
  if (private.tutor_by_guardian_token(tok)).user_id is distinct from u or not (p->>'reminder')::boolean or (p->>'reminders_left')::int <> 6 then raise exception 'FAIL parent email %', p; end if;
  select payload into p from public.email_outbox where to_email = 'v16-a@example.test';
  if p::text like '%' || tok || '%' then raise exception 'FAIL the approval link leaked to the tutor'; end if;
  if (select guardian_invite_count from public.tutor_profiles where user_id = u) <> 1 then raise exception 'FAIL used up a resend'; end if;
  log := log || 'first ok; ';

  -- Every other day, 7 in all, then it stops.
  for d in 1..40 loop perform private.send_tutor_guardian_reminders(noon + make_interval(days => d)); end loop;
  if pg_temp.mails('v16-a@example.test', 'tutor_guardian_reminder') <> 7 or pg_temp.mails('v16-pa@example.test', 'tutor_guardian_request') <> 7 then raise exception 'FAIL cadence'; end if;
  if (select guardian_last_invited_at from public.tutor_profiles where user_id = u) <> noon + interval '12 days' then raise exception 'FAIL not every other day'; end if;
  log := log || 'cadence ok; ';

  -- A corrected parent email starts again, to the new address only.
  update public.tutor_profiles set guardian_email = 'v16-pa2@example.test' where user_id = u;
  update public.tutor_profiles set guardian_last_invited_at = noon where user_id = u;
  perform private.send_tutor_guardian_reminders(noon + interval '25 hours');
  if pg_temp.mails('v16-pa2@example.test', 'tutor_guardian_request') <> 1 or pg_temp.mails('v16-pa@example.test', 'tutor_guardian_request') <> 7 then raise exception 'FAIL new address'; end if;

  -- Already waiting for weeks when this ships: picked up on the first run.
  perform pg_temp.new_tutor('v16-b@example.test', 'v16-pb@example.test', noon - interval '60 days', noon - interval '60 days');
  -- Just resent by the tutor; never finished signing up; approved; withdrawn: all left alone.
  perform pg_temp.new_tutor('v16-c@example.test', 'v16-pc@example.test', noon - interval '9 days', noon - interval '1 hour');
  perform pg_temp.new_tutor('v16-d@example.test', 'v16-pd@example.test', null, null);
  u := pg_temp.new_tutor('v16-e@example.test', 'v16-pe@example.test', noon - interval '9 days', noon - interval '9 days');
  perform public.tutor_guardian_approve_tap(private.issue_tutor_guardian_token(u), 'Pat Parent');
  update public.tutor_profiles set guardian_last_invited_at = noon - interval '9 days' where user_id = u;
  u2 := pg_temp.new_tutor('v16-f@example.test', 'v16-pf@example.test', noon - interval '9 days', noon - interval '9 days');
  tok := private.issue_tutor_guardian_token(u2);
  perform public.tutor_guardian_approve_tap(tok, 'Pat Parent');
  perform public.tutor_guardian_withdraw(tok);
  update public.tutor_profiles set guardian_last_invited_at = noon - interval '9 days' where user_id = u2;
  perform private.send_tutor_guardian_reminders(noon);
  if pg_temp.mails('v16-b@example.test', 'tutor_guardian_reminder') <> 1 then raise exception 'FAIL long wait missed'; end if;
  if (select count(*) from public.email_outbox where template in ('tutor_guardian_reminder', 'tutor_guardian_request') and to_email ~ '^v16-p?[cdef]@') <> 0 then raise exception 'FAIL reminded someone it should not'; end if;
  log := log || 'who ok; ';

  if pg_get_functiondef('private.run_maintenance()'::regprocedure) not like '%send_tutor_guardian_reminders()%' then raise exception 'FAIL not scheduled'; end if;
  perform private.run_maintenance();
  log := log || 'scheduled ok';
  raise exception 'ALL V16 TESTS PASSED (rolled back): %', log;
end $test$;
