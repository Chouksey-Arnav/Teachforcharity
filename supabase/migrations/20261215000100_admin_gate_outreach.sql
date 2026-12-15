-- Admin console, round 3
--
-- 1. Throttling for the single admin password (the website's server checks
--    the password; the database counts failed tries so guessing is slow even
--    across many serverless instances).
-- 2. Google Form sign-ups ("form contacts") and admin email outreach to them,
--    sent through the existing email queue from the program's address, with a
--    one-click unsubscribe link in every message.
--
-- Requires 20261214000100_admin_live.sql (private.admin_live_ping and the
-- role-only private.is_admin()).

-- ---------------------------------------------------------------------------
-- 1. Admin password throttle
-- ---------------------------------------------------------------------------
create table private.admin_gate_attempts (
  id bigint generated always as identity primary key,
  key_hash text not null,
  at timestamptz not null default now()
);
create index admin_gate_attempts_key_idx on private.admin_gate_attempts (key_hash, at desc);
create index admin_gate_attempts_at_idx on private.admin_gate_attempts (at desc);
revoke all on private.admin_gate_attempts from public, anon, authenticated;

-- True when another try is allowed: fewer than 8 failures from this caller and
-- fewer than 60 failures from everyone in the last 15 minutes.
create function public.admin_gate_allowed(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_key text := encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex');
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'Not allowed.' using hint = 'FORBIDDEN';
  end if;
  delete from private.admin_gate_attempts where at < now() - interval '1 day';
  return (select count(*) from private.admin_gate_attempts where key_hash = v_key and at > now() - interval '15 minutes') < 8
     and (select count(*) from private.admin_gate_attempts where at > now() - interval '15 minutes') < 60;
end $$;

create function public.admin_gate_result(p_key text, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_key text := encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex');
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'Not allowed.' using hint = 'FORBIDDEN';
  end if;
  if p_ok then
    delete from private.admin_gate_attempts where key_hash = v_key;
  else
    insert into private.admin_gate_attempts (key_hash) values (v_key);
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, data)
  values (null, case when p_ok then 'admin.password_ok' else 'admin.password_failed' end, 'admin', null,
          jsonb_build_object('caller', left(v_key, 12)));
end $$;

revoke execute on function public.admin_gate_allowed(text), public.admin_gate_result(text, boolean) from public, anon, authenticated;
grant execute on function public.admin_gate_allowed(text), public.admin_gate_result(text, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Form contacts and outreach
-- ---------------------------------------------------------------------------
create table public.form_contacts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  full_name text check (char_length(full_name) <= 120),
  form_name text check (char_length(form_name) <= 120),
  answers jsonb not null default '{}' check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 16384),
  source text not null default 'import' check (source in ('import', 'google_form', 'manual')),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_emailed_at timestamptz,
  unsubscribed_at timestamptz,
  unsubscribe_token uuid not null unique default gen_random_uuid()
);
create index form_contacts_form_idx on public.form_contacts (form_name);
create index form_contacts_created_idx on public.form_contacts (created_at desc);

create table public.outreach_campaigns (
  id uuid primary key default gen_random_uuid(),
  subject text not null check (char_length(subject) between 1 and 150),
  body text not null check (char_length(body) between 1 and 5000),
  audience text not null check (audience in ('all', 'never_emailed', 'form', 'one')),
  form_name text,
  recipients integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index outreach_campaigns_created_idx on public.outreach_campaigns (created_at desc);

alter table public.form_contacts enable row level security;
alter table public.outreach_campaigns enable row level security;
revoke all on public.form_contacts, public.outreach_campaigns from public, anon, authenticated;
grant select on public.form_contacts, public.outreach_campaigns to authenticated;
create policy "admins read form contacts" on public.form_contacts for select to authenticated using ((select private.is_admin()));
create policy "admins read outreach" on public.outreach_campaigns for select to authenticated using ((select private.is_admin()));

create trigger form_contacts_touch before update on public.form_contacts
  for each row execute function private.touch_updated_at();

-- Upsert one contact. Shared by the admin import and the Google Form webhook.
-- An unsubscribed contact stays unsubscribed; a blank field never erases a known one.
create function private.form_contact_upsert(p_email text, p_name text, p_form text, p_submitted timestamptz, p_answers jsonb, p_source text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_new boolean;
        v_answers jsonb := case when jsonb_typeof(p_answers) = 'object' then p_answers else '{}'::jsonb end;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then return 'skipped'; end if;
  -- Answers are extra detail: never let an oversized set fail the import of the contact itself.
  if pg_column_size(v_answers) > 16384 then v_answers := '{}'::jsonb; end if;
  insert into public.form_contacts as c (email, full_name, form_name, submitted_at, answers, source)
  values (v_email, nullif(left(btrim(coalesce(p_name, '')), 120), ''), nullif(left(btrim(coalesce(p_form, '')), 120), ''),
          p_submitted, v_answers, p_source)
  on conflict (email) do update set
    full_name = coalesce(excluded.full_name, c.full_name),
    form_name = coalesce(excluded.form_name, c.form_name),
    submitted_at = greatest(excluded.submitted_at, c.submitted_at),
    -- Merge with earlier answers; if that grows too big, keep only the newest.
    answers = case when pg_column_size(c.answers || excluded.answers) <= 16384 then c.answers || excluded.answers else excluded.answers end
  returning (xmax = 0) into v_new;
  return case when v_new then 'added' else 'updated' end;
end $$;
revoke execute on function private.form_contact_upsert(text, text, text, timestamptz, jsonb, text) from public, anon, authenticated;

-- Admin import: up to 2,000 rows a call, each {email, name, form, submitted_at, answers}.
create function public.admin_form_contacts_import(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v text; added int := 0; updated int := 0; skipped int := 0; v_ts timestamptz;
begin
  if not private.is_admin() or auth.uid() is null then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    raise exception 'Import up to 2,000 rows at a time.' using hint = 'BAD_INPUT'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      v_ts := nullif(r ->> 'submitted_at', '')::timestamptz;
    exception when others then v_ts := null;
    end;
    v := private.form_contact_upsert(r ->> 'email', r ->> 'name', r ->> 'form', v_ts, coalesce(r -> 'answers', '{}'::jsonb), 'import');
    if v = 'added' then added := added + 1; elsif v = 'updated' then updated := updated + 1; else skipped := skipped + 1; end if;
  end loop;
  perform private.audit('outreach.import', 'form_contacts', null, jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped));
  return jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped);
end $$;

create function public.admin_form_contact_delete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() or auth.uid() is null then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  delete from public.form_contacts where id = p_id;
  if not found then raise exception 'That contact is already gone.' using hint = 'NOT_FOUND'; end if;
  perform private.audit('outreach.contact_deleted', 'form_contact', p_id::text, '{}');
end $$;

-- Who a send reaches. Never anyone who unsubscribed.
create function private.outreach_audience(p_audience text, p_form text, p_contact uuid)
returns setof public.form_contacts language sql stable security definer set search_path = '' as $$
  select * from public.form_contacts c
  where c.unsubscribed_at is null
    and case p_audience
      when 'all' then true
      when 'never_emailed' then c.last_emailed_at is null
      when 'form' then c.form_name is not distinct from nullif(p_form, '')
      when 'one' then c.id = p_contact
      else false end
$$;
revoke execute on function private.outreach_audience(text, text, uuid) from public, anon, authenticated;

create function public.admin_outreach_count(p_audience text, p_form text default null, p_contact uuid default null) returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() or auth.uid() is null then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  return (select count(*) from private.outreach_audience(p_audience, p_form, p_contact));
end $$;

-- Queues one email per recipient from the program's address. At most 10 sends
-- an hour and 2,000 recipients a send, so a slip can't flood the mail account.
-- p_expected is the number the admin confirmed; if the list changed since,
-- nothing is sent. The count, the check and the send are one transaction, and
-- the contacts are locked so nobody joins or leaves the list mid-send.
create function public.admin_outreach_send(p_subject text, p_body text, p_audience text, p_expected integer, p_form text default null, p_contact uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_subject text := btrim(coalesce(p_subject, '')); v_body text := btrim(coalesce(p_body, ''));
        v_id uuid; n int := 0; c record; v_now int;
begin
  if not private.is_admin() or auth.uid() is null then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  if char_length(v_subject) not between 1 and 150 or char_length(v_body) not between 1 and 5000 then
    raise exception 'Write a subject (up to 150 characters) and a message (up to 5,000).' using hint = 'BAD_INPUT'; end if;
  if p_audience not in ('all', 'never_emailed', 'form', 'one') or (p_audience = 'one' and p_contact is null) or (p_audience = 'form' and nullif(btrim(coalesce(p_form, '')), '') is null) then
    raise exception 'Choose who should get this email.' using hint = 'BAD_INPUT'; end if;
  perform pg_advisory_xact_lock(hashtextextended('outreach:' || auth.uid()::text, 0));
  if (select count(*) from public.outreach_campaigns where created_by = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'That’s 10 sends this hour. Please wait before sending more.' using hint = 'RATE_LIMIT'; end if;
  lock table public.form_contacts in share row exclusive mode;
  v_now := (select count(*) from private.outreach_audience(p_audience, p_form, p_contact));
  if v_now > 2000 then
    raise exception 'That’s more than 2,000 people. Narrow it to one form first.' using hint = 'BAD_INPUT'; end if;
  if p_expected is null or v_now <> p_expected then
    raise exception 'The list changed: this would now reach % people. Check it and send again.', v_now using hint = 'STALE'; end if;

  insert into public.outreach_campaigns (subject, body, audience, form_name, created_by)
  values (v_subject, v_body, p_audience, nullif(btrim(coalesce(p_form, '')), ''), auth.uid()) returning id into v_id;

  for c in select * from private.outreach_audience(p_audience, p_form, p_contact) order by created_at loop
    perform private.enqueue_email(c.email, c.full_name, 'form_outreach', jsonb_build_object(
      'subject', v_subject, 'body', v_body, 'name', c.full_name, 'unsubscribe_token', c.unsubscribe_token),
      'outreach:' || v_id || ':' || c.email);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nobody matches that choice (people who unsubscribed are left out).' using hint = 'BAD_INPUT'; end if;

  update public.outreach_campaigns set recipients = n where id = v_id;
  update public.form_contacts set last_emailed_at = now() where id in (select id from private.outreach_audience(p_audience, p_form, p_contact));
  perform private.audit('outreach.send', 'outreach_campaign', v_id::text, jsonb_build_object('recipients', n, 'audience', p_audience));
  return n;
end $$;

revoke execute on function public.admin_form_contacts_import(jsonb), public.admin_form_contact_delete(uuid),
  public.admin_outreach_count(text, text, uuid), public.admin_outreach_send(text, text, text, integer, text, uuid) from public, anon;
grant execute on function public.admin_form_contacts_import(jsonb), public.admin_form_contact_delete(uuid),
  public.admin_outreach_count(text, text, uuid), public.admin_outreach_send(text, text, text, integer, text, uuid) to authenticated;

-- Anyone holding the link in an outreach email can unsubscribe that address.
create function public.form_contact_unsubscribe(p_token uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.form_contacts set unsubscribed_at = coalesce(unsubscribed_at, now()) where unsubscribe_token = p_token;
  return found;
end $$;
revoke execute on function public.form_contact_unsubscribe(uuid) from public;
grant execute on function public.form_contact_unsubscribe(uuid) to anon, authenticated;

-- The Google Form webhook (the website's server, after checking its secret).
create function public.form_contact_intake(p_email text, p_name text, p_form text, p_submitted timestamptz, p_answers jsonb)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'Not allowed.' using hint = 'FORBIDDEN';
  end if;
  return private.form_contact_upsert(p_email, p_name, p_form, coalesce(p_submitted, now()), p_answers, 'google_form');
end $$;
revoke execute on function public.form_contact_intake(text, text, text, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.form_contact_intake(text, text, text, timestamptz, jsonb) to service_role;

-- Live dashboard pings for the new tables.
create trigger admin_live_ping after insert or update or delete on public.form_contacts
  for each statement execute function private.admin_live_ping();
create trigger admin_live_ping after insert or update or delete on public.outreach_campaigns
  for each statement execute function private.admin_live_ping();
