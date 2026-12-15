-- Admin password throttle and form sign-up outreach (migration 20261215000100_admin_gate_outreach.sql).
-- Run after migrations with psql. All fixtures are rolled back.
--   - only the website's server (service role) can use the throttle, and it locks out after 8 failures
--   - only admins can read, import, count or email form contacts
--   - an import never duplicates an email and never undoes an unsubscribe
--   - a send queues one email per subscribed contact, from the program's queue, and records it
--   - anyone with the emailed token can unsubscribe; nobody else can
--   - the Google Form intake is service-only
begin;
create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', jsonb_build_object('sub',p_user,'role','authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_service() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
end $$;
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
end $$;

do $$
declare adm uuid:=gen_random_uuid(); fam uuid:=gen_random_uuid(); r jsonb; n int; tok uuid; ok boolean; i int;
begin
  insert into auth.users(id,email,aud,role,raw_user_meta_data) values
    (adm,'gate-admin@example.test','authenticated','authenticated','{"role":"family","full_name":"Admin"}'),
    (fam,'gate-family@example.test','authenticated','authenticated','{"role":"family","full_name":"Family"}');
  update public.profiles set role='admin' where id=adm;

  -- Throttle: service only.
  perform pg_temp.act_as(adm);
  begin
    perform public.admin_gate_allowed('x');
    raise exception 'FAIL a signed-in user could use the throttle';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.as_service();
  if not public.admin_gate_allowed('test-ip') then raise exception 'FAIL fresh caller throttled'; end if;
  for i in 1..8 loop perform public.admin_gate_result('test-ip', false); end loop;
  if public.admin_gate_allowed('test-ip') then raise exception 'FAIL 8 failures did not lock out'; end if;
  if not public.admin_gate_allowed('other-ip') then raise exception 'FAIL lockout spilled to another caller'; end if;
  perform public.admin_gate_result('test-ip', true);
  if not public.admin_gate_allowed('test-ip') then raise exception 'FAIL success did not clear failures'; end if;
  execute 'reset role';
  if exists (select 1 from public.audit_log where action like 'admin.password%' and data::text like '%test-ip%') then
    raise exception 'FAIL raw caller key stored in the audit log'; end if;

  -- Contacts: admins only.
  perform pg_temp.act_as(fam);
  begin
    perform public.admin_form_contacts_import('[{"email":"x@outreach.test"}]');
    raise exception 'FAIL a family could import contacts';
  exception when others then if sqlerrm not like 'Admins only%' then raise; end if;
  end;
  perform pg_temp.act_as(adm);
  r := public.admin_form_contacts_import('[
    {"email":" Ada@Outreach.test ","name":"Ada","form":"Spring","answers":{"Grade":"7"}},
    {"email":"ben@outreach.test","name":"Ben","form":"Spring"},
    {"email":"cy@outreach.test","form":"Fall","submitted_at":"not a date"},
    {"email":"nope"}]');
  if r <> '{"added":3,"updated":0,"skipped":1}'::jsonb then raise exception 'FAIL import result %', r; end if;
  r := public.admin_form_contacts_import('[{"email":"ada@outreach.test","name":"","answers":{"Instrument":"Violin"}}]');
  if r ->> 'updated' <> '1' then raise exception 'FAIL re-import should update: %', r; end if;
  if (select full_name from public.form_contacts where email='ada@outreach.test') <> 'Ada' then raise exception 'FAIL blank name erased a known one'; end if;
  if (select answers from public.form_contacts where email='ada@outreach.test') <> '{"Grade":"7","Instrument":"Violin"}'::jsonb then raise exception 'FAIL answers not merged'; end if;
  if (select count(*) from public.form_contacts where email like '%@outreach.test') <> 3 then raise exception 'FAIL admin cannot read contacts'; end if;

  perform pg_temp.act_as(fam);
  if (select count(*) from public.form_contacts) <> 0 then raise exception 'FAIL a family can read form contacts'; end if;
  begin
    insert into public.form_contacts(email) values ('direct@outreach.test');
    raise exception 'FAIL direct insert allowed';
  exception when insufficient_privilege then null;
  end;

  -- Unsubscribe by token, as a stranger.
  execute 'reset role';
  select unsubscribe_token into tok from public.form_contacts where email='ben@outreach.test';
  perform pg_temp.as_anon();
  if not public.form_contact_unsubscribe(tok) then raise exception 'FAIL unsubscribe by token'; end if;
  if public.form_contact_unsubscribe(gen_random_uuid()) then raise exception 'FAIL random token unsubscribed someone'; end if;
  begin
    perform count(*) from public.form_contacts;
    raise exception 'FAIL anon can read contacts';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  -- A later import doesn't resubscribe.
  perform pg_temp.act_as(adm);
  perform public.admin_form_contacts_import('[{"email":"ben@outreach.test","name":"Ben O"}]');
  execute 'reset role';
  if (select unsubscribed_at from public.form_contacts where email='ben@outreach.test') is null then raise exception 'FAIL import resubscribed'; end if;

  -- Counting and sending.
  perform pg_temp.act_as(adm);
  if public.admin_outreach_count('form','Spring') <> 1 then raise exception 'FAIL count should skip the unsubscribed'; end if;
  if public.admin_outreach_count('all') <> 2 then raise exception 'FAIL count all'; end if;
  begin
    perform public.admin_outreach_send('', 'body', 'all', 2);
    raise exception 'FAIL empty subject accepted';
  exception when others then if sqlerrm not like 'Write a subject%' then raise; end if;
  end;
  begin
    perform public.admin_outreach_send('Hi', 'body', 'form', 1, null);
    raise exception 'FAIL form send without a form';
  exception when others then if sqlerrm not like 'Choose who%' then raise; end if;
  end;
  begin
    perform public.admin_outreach_send('Hi', 'Welcome', 'all', 3);
    raise exception 'FAIL a stale confirmed count sent anyway';
  exception when others then if sqlerrm not like 'The list changed%' then raise; end if;
  end;
  n := public.admin_outreach_send('Hi {first_name}', 'Welcome', 'all', 2);
  if n <> 2 then raise exception 'FAIL send count %', n; end if;
  execute 'reset role';
  if (select count(*) from public.email_outbox where template='form_outreach' and to_email in ('ada@outreach.test','cy@outreach.test')) <> 2 then raise exception 'FAIL emails not queued'; end if;
  if exists (select 1 from public.email_outbox where template='form_outreach' and to_email='ben@outreach.test') then raise exception 'FAIL emailed an unsubscribed person'; end if;
  if (select payload ->> 'unsubscribe_token' from public.email_outbox where template='form_outreach' and to_email='ada@outreach.test') is null then raise exception 'FAIL no unsubscribe token in the email'; end if;
  if (select count(*) from public.form_contacts where last_emailed_at is not null and email like '%@outreach.test') <> 2 then raise exception 'FAIL last_emailed_at'; end if;
  perform pg_temp.act_as(adm);
  if public.admin_outreach_count('never_emailed') <> 0 then raise exception 'FAIL never_emailed after a send'; end if;
  -- Rate limit: 10 sends an hour.
  for i in 2..10 loop perform public.admin_outreach_send('Again '||i, 'x', 'all', 2); end loop;
  begin
    perform public.admin_outreach_send('One more', 'x', 'all', 2);
    raise exception 'FAIL 11th send in an hour allowed';
  exception when others then if sqlerrm not like 'That’s 10 sends%' then raise; end if;
  end;

  -- Oversized answers never block the contact itself.
  r := public.admin_form_contacts_import(jsonb_build_array(jsonb_build_object('email','big@outreach.test',
         'answers',(select jsonb_object_agg('Q'||g, repeat(md5(g::text), 20)) from generate_series(1,60) g))));
  if r ->> 'added' <> '1' then raise exception 'FAIL oversized answers blocked the import: %', r; end if;

  -- Intake: service only.
  perform pg_temp.act_as(adm);
  begin
    perform public.form_contact_intake('dee@outreach.test', 'Dee', 'Spring', now(), '{}');
    raise exception 'FAIL a signed-in user could use the form intake';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.as_service();
  if public.form_contact_intake('Dee@Outreach.test', 'Dee', 'Spring', null, '{"Q":"A"}') <> 'added' then raise exception 'FAIL intake add'; end if;
  if public.form_contact_intake('bad', null, null, null, '{}') <> 'skipped' then raise exception 'FAIL intake bad email'; end if;

  execute 'reset role';
  if (select source from public.form_contacts where email='dee@outreach.test') <> 'google_form' then raise exception 'FAIL intake source'; end if;
  raise notice 'ALL ADMIN GATE AND OUTREACH TESTS PASSED';
end $$;
rollback;
