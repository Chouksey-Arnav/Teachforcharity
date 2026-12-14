-- Admin live channel (migration 20261214000100_admin_live.sql).
-- Run after migrations with psql. All fixtures are rolled back.
--   - a write to a program table broadcasts one ping on admin:live
--   - the ping carries no row data
--   - only an admin session can read admin:live
--   - nobody can broadcast on admin:live from a browser session
begin;
create function pg_temp.act_as(p_user uuid, p_mfa boolean default false, p_topic text default 'admin:live') returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', jsonb_build_object('sub',p_user,'role','authenticated',
    'aal',case when p_mfa then 'aal2' else 'aal1' end,
    'amr',case when p_mfa then jsonb_build_array(jsonb_build_object('method','totp','timestamp',extract(epoch from now())::bigint)) else '[]'::jsonb end)::text,true);
  perform set_config('realtime.topic', p_topic, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.visible() returns int language sql as $$
  select count(*)::int from realtime.messages where topic = 'admin:live'
$$;

do $$
declare adm uuid:=gen_random_uuid(); fam uuid:=gen_random_uuid(); before int; after int; p jsonb; n int;
begin
  insert into auth.users(id,email,aud,role,raw_user_meta_data) values
    (adm,'live-admin@example.test','authenticated','authenticated','{"role":"family","full_name":"Admin"}'),
    (fam,'live-family@example.test','authenticated','authenticated','{"role":"family","full_name":"Family"}');
  update public.profiles set role='admin' where id=adm;

  -- A statement on a program table sends exactly one ping, however many rows it touches.
  select count(*) into before from realtime.messages where topic='admin:live';
  update public.profiles set full_name = full_name where id in (adm, fam);
  select count(*) into after from realtime.messages where topic='admin:live';
  if after - before <> 1 then raise exception 'FAIL one ping per statement: got %', after - before; end if;

  select payload into p from realtime.messages where topic='admin:live' order by inserted_at desc, id desc limit 1;
  if p ->> 'table' <> 'profiles' or p ->> 'op' <> 'update' then raise exception 'FAIL ping content: %', p; end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('table','op','at','id')) then
    raise exception 'FAIL ping carries row data: %', p; end if;

  -- Bookkeeping tables don't ping.
  select count(*) into before from realtime.messages where topic='admin:live';
  insert into public.known_devices(user_id, device_hash) values (fam, repeat('a', 64)) on conflict do nothing;
  select count(*) into after from realtime.messages where topic='admin:live';
  if after <> before then raise exception 'FAIL known_devices should not ping'; end if;

  -- Who can listen.
  perform pg_temp.act_as(adm, true);
  if pg_temp.visible() = 0 then raise exception 'FAIL admin cannot hear admin:live'; end if;
  perform pg_temp.act_as(adm, false);
  if pg_temp.visible() = 0 then raise exception 'FAIL password-signed-in admin cannot hear admin:live'; end if;
  perform pg_temp.act_as(fam, true);
  if pg_temp.visible() <> 0 then raise exception 'FAIL family account hears admin:live'; end if;
  perform pg_temp.act_as(adm, true, 'some-other-topic');
  select count(*) into n from realtime.messages where topic='admin:live';
  if n <> 0 then raise exception 'FAIL admin:live rows leak to another topic''s join'; end if;

  -- Nobody broadcasts on it from the browser.
  perform pg_temp.act_as(adm, true);
  begin
    insert into realtime.messages(topic, extension, event, payload, private)
      values ('admin:live', 'broadcast', 'change', '{"table":"fake"}', true);
    raise exception 'FAIL a browser session could broadcast on admin:live';
  exception when insufficient_privilege then null;
  end;

  -- The sign-in helpers are for the website's server (service role) only.
  perform pg_temp.act_as(fam, false);
  begin
    perform public.admin_signin_promote(fam);
    raise exception 'FAIL a family account could make itself an admin';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_signin_role('live-admin@example.test');
    raise exception 'FAIL a family account could look up roles by email';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  if (select role from public.profiles where id = fam) <> 'family' then raise exception 'FAIL family role changed'; end if;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  if public.admin_signin_role('LIVE-FAMILY@example.test') <> 'family' then raise exception 'FAIL role lookup'; end if;
  perform public.admin_signin_promote(fam);
  if (select role from public.profiles where id = fam) <> 'admin' then raise exception 'FAIL service role could not promote'; end if;

  execute 'reset role';
  raise notice 'ALL ADMIN LIVE TESTS PASSED';
end $$;
rollback;
