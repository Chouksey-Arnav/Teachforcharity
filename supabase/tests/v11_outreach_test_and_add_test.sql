-- Outreach test copy and add-one-person (migration 20261217000100_outreach_test_and_add.sql).
-- Run after migrations with psql. All fixtures are rolled back.
begin;
create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', jsonb_build_object('sub',p_user,'role','authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

do $$
declare adm uuid:=gen_random_uuid(); fam uuid:=gen_random_uuid(); v text; i int;
begin
  insert into auth.users(id,email,aud,role,raw_user_meta_data) values
    (adm,'v11-admin@example.test','authenticated','authenticated','{"role":"family","full_name":"Admin"}'),
    (fam,'v11-family@example.test','authenticated','authenticated','{"role":"family","full_name":"Family"}');
  update public.profiles set role='admin' where id=adm;

  -- Test copy: admins only, only to their own address, no unsubscribe token.
  perform pg_temp.act_as(fam);
  begin
    perform public.admin_outreach_test('Hi', 'Body');
    raise exception 'FAIL a family could send a test';
  exception when others then if sqlerrm not like 'Admins only%' then raise; end if;
  end;
  perform pg_temp.act_as(adm);
  v := public.admin_outreach_test('Hi', 'Body');
  if v <> 'v11-admin@example.test' then raise exception 'FAIL test went to %', v; end if;
  execute 'reset role';
  if (select count(*) from public.email_outbox where template='form_outreach' and to_email='v11-admin@example.test' and (payload->>'test')::boolean) <> 1 then
    raise exception 'FAIL test copy not queued to the admin'; end if;
  if exists (select 1 from public.email_outbox where template='form_outreach' and to_email='v11-admin@example.test' and payload ? 'unsubscribe_token') then
    raise exception 'FAIL test copy carries an unsubscribe token'; end if;
  perform pg_temp.act_as(adm);
  for i in 2..20 loop perform public.admin_outreach_test('Hi '||i, 'Body'); end loop;
  begin
    perform public.admin_outreach_test('One more', 'Body');
    raise exception 'FAIL 21st test in an hour allowed';
  exception when others then if sqlerrm not like 'That’s 20 test emails%' then raise; end if;
  end;

  -- Add one person.
  if public.admin_form_contact_add(' Zoe@Example.test ', 'Zoe', 'Spring') <> 'added' then raise exception 'FAIL add'; end if;
  if public.admin_form_contact_add('zoe@example.test', null, null) <> 'updated' then raise exception 'FAIL re-add should update'; end if;
  begin
    perform public.admin_form_contact_add('not an email');
    raise exception 'FAIL bad email accepted';
  exception when others then if sqlerrm not like 'That isn’t a valid email%' then raise; end if;
  end;
  execute 'reset role';
  if (select source || ' ' || full_name || ' ' || form_name from public.form_contacts where email='zoe@example.test') <> 'manual Zoe Spring' then
    raise exception 'FAIL added contact details'; end if;
  -- Re-adding someone from a form import keeps their original sign-up date.
  perform private.form_contact_upsert('old@example.test', 'Old', 'Fall', '2026-01-02T03:04:05Z', '{}'::jsonb, 'import');
  perform pg_temp.act_as(adm);
  if public.admin_form_contact_add('Old@example.test', null, null) <> 'updated' then raise exception 'FAIL re-add imported'; end if;
  execute 'reset role';
  if (select submitted_at from public.form_contacts where email='old@example.test') <> '2026-01-02T03:04:05Z'::timestamptz then
    raise exception 'FAIL re-add changed the sign-up date'; end if;
  if (select submitted_at from public.form_contacts where email='zoe@example.test') is null then
    raise exception 'FAIL a new manual contact has no sign-up date'; end if;
  perform pg_temp.act_as(fam);
  begin
    perform public.admin_form_contact_add('x@example.test');
    raise exception 'FAIL a family could add a contact';
  exception when others then if sqlerrm not like 'Admins only%' then raise; end if;
  end;
  execute 'reset role';
  raise notice 'ALL OUTREACH TEST-AND-ADD TESTS PASSED';
end $$;
rollback;
