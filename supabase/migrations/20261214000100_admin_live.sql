-- ===========================================================================
-- Admin console: simple sign-in, live updates, and the program's admin account
--
-- 0. Admin powers follow the admin role alone. Two-factor sign-in is no
--    longer required (the program owner chose a simpler email, then password
--    sign-in). The console's sign-in proves the admin email's inbox with a
--    one-time code before any password can be set for it.
--
-- 1. A private Realtime channel, "admin:live". Whenever a statement changes
--    one of the program's tables, the database broadcasts one tiny message
--    there: which table, and whether rows were inserted, updated or deleted.
--    It never carries row data, so nothing about a student, tutor or family
--    can leak through it. The console hears the ping and re-reads its pages
--    as the signed-in admin, so row-level security still decides what shows.
--
--    Only a signed-in admin (private.is_admin()) may join the channel. Nobody may send
--    on it from the browser: there is no insert policy for this topic.
--
-- 2. smartcrickai@gmail.com becomes an admin, if that account already exists
--    and its email is confirmed.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 0. Admin = role admin (service role keeps full access)
-- ---------------------------------------------------------------------------
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt() ->> 'role'), '') = 'service_role'
      or exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin')
$$;

-- ---------------------------------------------------------------------------
-- 1. The broadcast
-- ---------------------------------------------------------------------------
create or replace function private.admin_live_ping()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- A broadcast must never break the write that caused it.
  begin
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', lower(tg_op), 'at', now()),
      'change',
      'admin:live',
      true
    );
  exception when others then
    raise warning 'admin_live_ping: %', sqlerrm;
  end;
  return null;
end $$;
revoke execute on function private.admin_live_ping() from public, anon, authenticated;

-- One trigger per table, fired once per statement (not per row), so a bulk
-- update sends one ping. Tables that only hold sign-in codes, devices, push
-- subscriptions or bookkeeping are left out on purpose.
do $$
declare
  t text;
  live_tables text[] := array[
    'profiles', 'tutor_profiles', 'tutor_subjects', 'tutor_verifications', 'tutor_guardian_links', 'tutor_offers',
    'students', 'student_subjects', 'guardians', 'consents', 'parent_invites',
    'teacherships', 'sessions', 'session_events', 'lesson_series', 'assignments', 'practice_checks',
    'threads', 'messages', 'message_blocks', 'moderation_flags', 'incidents',
    'contact_messages', 'instrument_waitlist', 'interest_signups',
    'email_outbox', 'audit_log', 'partners', 'subjects', 'app_settings',
    'admin_communication_threads', 'admin_communication_messages'
  ];
begin
  foreach t in array live_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists admin_live_ping on public.%I', t);
      execute format(
        'create trigger admin_live_ping after insert or update or delete on public.%I
           for each statement execute function private.admin_live_ping()', t);
    end if;
  end loop;
end $$;

-- Who may listen. Realtime checks this policy when a browser joins a private
-- channel, using that browser's own sign-in token.
drop policy if exists "admins hear admin:live" on realtime.messages;
create policy "admins hear admin:live" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'admin:live'
    and (select private.is_admin())
  );

-- ---------------------------------------------------------------------------
-- 2. The program's admin account
-- ---------------------------------------------------------------------------
-- Same effect as Admin -> Settings -> set role, done once from here. If the
-- account doesn't exist yet, sign up at /signup with that email, confirm it,
-- then run the update below in the SQL Editor.
do $$
declare
  v_id uuid;
  v_old public.user_role;
begin
  select u.id, p.role into v_id, v_old
  from auth.users u
  join public.profiles p on p.id = u.id
  where lower(u.email) = 'smartcrickai@gmail.com'
    and u.email_confirmed_at is not null;

  if v_id is null then
    raise notice 'No confirmed account for smartcrickai@gmail.com yet. Sign up with it, then run: update public.profiles set role = ''admin'' where email = ''smartcrickai@gmail.com'';';
  elsif v_old <> 'admin' then
    update public.profiles set role = 'admin', partner_id = null where id = v_id;
    perform private.audit('user.role', 'profile', v_id::text,
      jsonb_build_object('from', v_old, 'to', 'admin', 'by', 'migration 20261214000100'));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Helpers for the console's email-then-password sign-in
-- ---------------------------------------------------------------------------
-- The service key has no direct access to profiles (20261014000200), so the
-- sign-in reads and sets the admin role through these. Only the service role
-- (the website's server) can call them.
create or replace function public.admin_signin_role(p_email text)
returns text language sql stable security definer set search_path = '' as $$
  select role::text from public.profiles where email = lower(btrim(p_email)) limit 1
$$;

create or replace function public.admin_signin_promote(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old public.user_role;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'Not allowed.' using hint = 'FORBIDDEN';
  end if;
  select role into v_old from public.profiles where id = p_user;
  if not found then raise exception 'User not found.' using hint = 'NOT_FOUND'; end if;
  if v_old = 'admin' then return; end if;
  update public.profiles set role = 'admin', partner_id = null where id = p_user;
  perform private.audit('user.role', 'profile', p_user::text,
    jsonb_build_object('from', v_old, 'to', 'admin', 'by', 'admin email sign-in'));
end $$;

revoke execute on function public.admin_signin_role(text), public.admin_signin_promote(uuid) from public, anon, authenticated;
grant execute on function public.admin_signin_role(text), public.admin_signin_promote(uuid) to service_role;
