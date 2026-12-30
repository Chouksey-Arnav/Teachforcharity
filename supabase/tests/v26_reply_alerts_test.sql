-- An answer to the program emails every admin, once per conversation every 10 minutes, without the text.
-- Runs as real roles, then rolls everything back.
--   Success looks like:  ERROR: ALL V26 TESTS PASSED (rolled back): ...
create or replace function pg_temp.act_as(p uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

do $test$
declare
  adm uuid := gen_random_uuid(); tut uuid := gen_random_uuid(); mom uuid := gen_random_uuid();
  th_t uuid; th_m uuid; n int; admins int; p jsonb; log text := '';
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (adm, 'v26-adm@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Ada Admin"}'),
    (tut, 'v26-tut@example.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Maya Rodriguez"}'),
    (mom, 'v26-mom@example.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Pat Parent"}');
  update public.profiles set role = 'admin' where id = adm;
  update public.profiles set account_kind = 'parent' where id = mom;
  update public.app_settings set admin_emails = array['v26-extra@example.test', 'V26-ADM@example.test'];
  select count(distinct lower(e)) into admins from (select unnest(admin_emails) e from public.app_settings union all select email from public.profiles where role = 'admin') x;

  perform pg_temp.act_as(adm);
  perform public.admin_message_send('tutor', tut, 'Hello Maya');
  perform public.admin_message_send('parent', mom, 'Hello Pat');
  execute 'reset role';
  select id into th_t from public.admin_communication_threads where family_id = tut;
  select id into th_m from public.admin_communication_threads where family_id = mom;
  if exists (select 1 from public.email_outbox where template = 'staff_reply' and payload ->> 'staff_thread_id' in (th_t::text, th_m::text)) then raise exception 'FAIL alerted before any answer'; end if;

  -- A refused answer alerts nobody.
  perform pg_temp.act_as(tut);
  if public.family_comms_send(th_t, 'Call 919-555-0199') is not null then raise exception 'FAIL phone number let through'; end if;
  execute 'reset role';
  if exists (select 1 from public.email_outbox where template = 'staff_reply' and payload ->> 'staff_thread_id' = th_t::text) then raise exception 'FAIL alerted for a refused answer'; end if;

  -- Two answers in a row: one email to each admin.
  perform pg_temp.act_as(tut);
  if public.family_comms_send(th_t, 'My secret answer') is null or public.family_comms_send(th_t, 'And another') is null then raise exception 'FAIL tutor can''t answer'; end if;
  execute 'reset role';
  select count(*), count(distinct to_email) into n, admins from public.email_outbox where template = 'staff_reply' and payload ->> 'staff_thread_id' = th_t::text;
  if n <> admins or n < 2 then raise exception 'FAIL % emails to % admins', n, admins; end if;
  if (select count(*) from public.email_outbox where template = 'staff_reply' and payload ->> 'staff_thread_id' = th_t::text and to_email in ('v26-extra@example.test', 'v26-adm@example.test')) <> 2 then raise exception 'FAIL an admin was missed'; end if;
  select payload into p from public.email_outbox where template = 'staff_reply' and to_email = 'v26-adm@example.test' and payload ->> 'staff_thread_id' = th_t::text;
  if p ->> 'sender_first' <> 'Maya' or p ->> 'audience' <> 'tutor' then raise exception 'FAIL who answered: %', p; end if;
  if exists (select 1 from public.email_outbox where template = 'staff_reply' and payload::text ~ 'secret|another|Rodriguez') then raise exception 'FAIL the text or full name is in the alert'; end if;
  if exists (select 1 from public.email_outbox where template = 'staff_reply' and to_email in ('v26-tut@example.test', 'v26-mom@example.test')) then raise exception 'FAIL alerted someone who isn''t an admin'; end if;
  log := log || 'tutor answer ok; ';

  -- Another conversation has its own alert.
  perform pg_temp.act_as(mom);
  if public.family_comms_send(th_m, 'Thank you') is null then raise exception 'FAIL parent can''t answer'; end if;
  execute 'reset role';
  if not exists (select 1 from public.email_outbox where template = 'staff_reply' and to_email = 'v26-adm@example.test' and payload ->> 'staff_thread_id' = th_m::text and payload ->> 'audience' = 'parent') then raise exception 'FAIL no alert for the parent'; end if;
  log := log || 'parent answer ok';
  raise exception 'ALL V26 TESTS PASSED (rolled back): %', log;
end $test$;
