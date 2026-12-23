-- Easy sign-up for everyone (docs/superpowers/specs/2026-12-23-easy-signup-design.md).
--
-- Students register themselves again, but their account holds only what COPPA allows
-- (first name, their email, a parent's name and email) and stays locked until a parent
-- approves. Parents approve or sign with one tap. Tutors add their free times and Meet
-- link after sign-up; families can't see them until both are there.
--
-- Additive: the site that was live before this keeps working against it.

-- ---------------------------------------------------------------------------
-- 1. Same inbox? "kid+mom@gmail.com" and "k.id@gmail.com" are both the kid.
-- ---------------------------------------------------------------------------
create or replace function private.mailbox_key(p_email text)
returns text language sql immutable set search_path = '' as $$
  select case
    when split_part(e, '@', 2) in ('gmail.com', 'googlemail.com')
      then replace(split_part(split_part(e, '@', 1), '+', 1), '.', '') || '@gmail.com'
    else split_part(split_part(e, '@', 1), '+', 1) || '@' || split_part(e, '@', 2)
  end
  from (select lower(btrim(coalesce(p_email, ''))) as e) x
$$;

-- ---------------------------------------------------------------------------
-- 2. A student sign-up is a student account again (it used to become a parent's)
-- ---------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_role text := new.raw_user_meta_data ->> 'role';
  r public.user_role := case when v_role = 'tutor' then 'tutor'::public.user_role else 'family'::public.user_role end;
begin
  insert into public.profiles (id, role, account_kind, email, full_name)
  values (new.id, r, case when r = 'family' then case when v_role = 'student' then 'student' else 'parent' end end,
          lower(new.email), left(coalesce(btrim(new.raw_user_meta_data ->> 'full_name'), ''), 120));
  if r = 'tutor' then
    insert into public.tutor_profiles (user_id) values (new.id);
  end if;
  -- The invitation has done its job once the parent has an account.
  if v_role is distinct from 'student' then
    delete from public.parent_invites where parent_email = lower(new.email);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Before a parent approves, a student account can't store anything more
-- ---------------------------------------------------------------------------
alter table public.students alter column grade drop not null;

create or replace function private.waiting_for_first_approval(p_student uuid, p_family uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = p_family and account_kind = 'student')
     and not exists (select 1 from public.consents where student_id = p_student)
$$;

create or replace function private.student_data_needs_consent()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Only what a signed-in person saves; maintenance and admin jobs have no auth.uid().
  if auth.uid() is null then return new; end if;
  if tg_table_name = 'students' then
    if (new.grade is not null or new.school is not null or new.county is not null or new.notes is not null
        or new.learning_style is not null or new.explain_style is not null
        or cardinality(new.goals) > 0 or cardinality(new.interests) > 0 or cardinality(new.availability) > 0)
       and private.waiting_for_first_approval(new.id, new.family_id) then
      raise exception 'Your parent or guardian needs to approve your account first.' using hint = 'PARENT_FIRST';
    end if;
  elsif exists (select 1 from public.students s where s.id = new.student_id
                and private.waiting_for_first_approval(s.id, s.family_id)) then
    raise exception 'Your parent or guardian needs to approve your account first.' using hint = 'PARENT_FIRST';
  end if;
  return new;
end $$;
create trigger student_data_needs_consent before insert or update on public.students
  for each row execute function private.student_data_needs_consent();
create trigger student_data_needs_consent before insert or update on public.student_subjects
  for each row execute function private.student_data_needs_consent();

-- Parents are emailed about at most 5 different student accounts a day, and never the student's own inbox.
select private.patch_function('public.student_set_guardian(text,text)'::regprocedure,
$o$  if v_email = v_me.email then$o$,
$n$  if private.mailbox_key(v_email) = private.mailbox_key(v_me.email) then$n$);
select private.patch_function('public.student_set_guardian(text,text)'::regprocedure,
$o$  if private.message_violation(v_name) is not null then$o$,
$n$  if private.message_violation(v_name) is not null or v_name ~ '[0-9@/:<>]' or char_length(v_name) > 120 then$n$);
select private.patch_function('public.student_set_guardian(text,text)'::regprocedure,
$o$  select * into g from public.guardians where student_id = v_student.id for update;$o$,
$n$  if (select count(*) from public.guardians where email = v_email and account_id <> v_uid
      and last_invited_at > now() - interval '1 day') >= 5 then
    raise exception 'That address has had a lot of requests today. Please try again tomorrow.' using hint = 'RATE_LIMIT';
  end if;
  select * into g from public.guardians where student_id = v_student.id for update;$n$);

-- The whole student sign-up in one step: agree, make the (nearly empty) profile, email the parent.
create or replace function public.student_start(p_first_name text, p_guardian_name text, p_guardian_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me public.profiles;
  v_first text := btrim(coalesce(p_first_name, ''));
begin
  select * into v_me from public.profiles where id = auth.uid();
  if not found or v_me.account_kind is distinct from 'student' then
    raise exception 'Only student accounts start this way.' using hint = 'FORBIDDEN';
  end if;
  if char_length(v_first) not between 1 and 40 or v_first ~ '[0-9@/:<>]' or private.message_violation(v_first) is not null then
    raise exception 'Please enter just your first name.' using hint = 'BAD_NAME';
  end if;
  update public.profiles set full_name = v_first,
    terms_version = (select terms_version from public.app_settings), terms_accepted_at = now()
  where id = v_me.id;
  if exists (select 1 from public.students where family_id = v_me.id) then
    update public.students set first_name = v_first where family_id = v_me.id;
  else
    insert into public.students (family_id, first_name) values (v_me.id, v_first);
  end if;
  perform public.student_set_guardian(p_guardian_name, p_guardian_email);
end $$;

-- ---------------------------------------------------------------------------
-- 4. One-tap approval. The click is the signature; the form version, name, time and
--    browser are recorded with it. The phone number is asked for afterwards.
-- ---------------------------------------------------------------------------
alter table public.consents alter column guardian_phone drop not null;
alter table public.consents add column method text not null default 'typed' check (method in ('typed', 'one_tap'));
comment on column public.consents.method is 'typed: typed-name signature. one_tap: pressed the approve button under the full list of terms.';

select private.patch_function(f, 'btrim(p_phone)', $n$nullif(btrim(p_phone), '')$n$),
       private.patch_function(f, 'guardian_phone = excluded.guardian_phone', 'guardian_phone = coalesce(excluded.guardian_phone, consents.guardian_phone)'),
       private.patch_function(f, 'signed_at = now(), revoked_at = null', $n$signed_at = now(), revoked_at = null, method = 'typed'$n$)
from unnest(array[
  'public.guardian_sign_consent(text,text,text,text,text,boolean,boolean,boolean,boolean,boolean,boolean,boolean,text)'::regprocedure,
  'public.sign_consent(uuid,text,text,text,text,boolean,boolean,boolean,boolean,boolean,boolean,text)'::regprocedure]) f;

-- A student's parent, from the emailed link.
create or replace function public.guardian_approve(p_token text, p_name text, p_user_agent text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  g public.guardians;
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  g := private.guardian_by_token(p_token);
  if g.id is null then raise exception 'This link has expired. Ask for a new one below.' using hint = 'INVALID_LINK'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'Enter your full name.' using hint = 'BAD_INPUT'; end if;
  -- Opened in the browser where the student is signed in: that's the student, or a shared computer. Either way, stop.
  if auth.uid() = g.account_id then
    raise exception 'You''re signed in as the student on this device. Sign out first, or open the link on your own phone.' using hint = 'STUDENT_SIGNED_IN';
  end if;
  if exists (select 1 from public.students where id = g.student_id and lower(btrim(first_name)) = lower(v_name)) then
    raise exception 'A parent or guardian needs to approve, not the student. Enter your own name.' using hint = 'SAME_PERSON';
  end if;
  v_id := public.guardian_sign_consent(p_token, v_name, 'Parent or guardian', null, v_name,
    true, true, true, true, true, true, true, p_user_agent);
  update public.consents set method = 'one_tap' where id = v_id;
  return v_id;
end $$;

create or replace function public.guardian_set_phone(p_token text, p_phone text)
returns void language plpgsql security definer set search_path = '' as $$
declare g public.guardians;
begin
  g := private.guardian_by_token(p_token);
  if g.id is null then raise exception 'This link has expired. Ask for a new one below.' using hint = 'INVALID_LINK'; end if;
  update public.consents set guardian_phone = nullif(btrim(p_phone), '') where student_id = g.student_id and revoked_at is null;
end $$;

-- A parent with their own account, signing for a child they added.
create or replace function public.sign_consent_tap(p_student uuid, p_user_agent text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  v_id uuid;
begin
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'Please sign in.' using hint = 'AUTH'; end if;
  if char_length(btrim(p.full_name)) < 2 then raise exception 'Add your full name first.' using hint = 'BAD_INPUT'; end if;
  v_id := public.sign_consent(p_student, p.full_name, 'Parent or guardian', p.phone, p.full_name,
    true, true, true, true, true, true, p_user_agent);
  update public.consents set method = 'one_tap' where id = v_id;
  return v_id;
end $$;

-- A tutor's parent, from the emailed link.
create or replace function public.tutor_guardian_approve_tap(p_token text, p_name text, p_user_agent text default null)
returns public.tutor_status language plpgsql security definer set search_path = '' as $$
declare
  t public.tutor_profiles;
  v_status public.tutor_status;
begin
  t := private.tutor_by_guardian_token(p_token);
  if auth.uid() = t.user_id then
    raise exception 'You''re signed in as the tutor on this device. Sign out first, or open the link on your own phone.' using hint = 'TUTOR_SIGNED_IN';
  end if;
  v_status := public.tutor_guardian_approve(p_token, p_name, 'Parent or guardian', p_name, true, true, true);
  perform private.audit('tutor.guardian_approval_method', 'tutor', t.user_id::text, jsonb_build_object(
    'method', 'one_tap', 'name', left(btrim(p_name), 120), 'agreement_version', t.agreement_version, 'user_agent', left(p_user_agent, 400)));
  return v_status;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Finishing sign-up: ask for less, check the same safety rules
-- ---------------------------------------------------------------------------
-- Student: only after a parent approved.
select private.patch_function('public.complete_onboarding()'::regprocedure,
$o$    if not exists (select 1 from public.guardians where account_id = p.id) then
      v_missing := array_append(v_missing, 'your parent or guardian''s email');
    end if;$o$,
$n$    if not exists (select 1 from public.students s where s.family_id = p.id and s.grade is not null) then
      v_missing := array_append(v_missing, 'your grade');
    end if;
    if not exists (select 1 from public.guardians where account_id = p.id) then
      v_missing := array_append(v_missing, 'your parent or guardian''s email');
    elsif not exists (select 1 from public.students s where s.family_id = p.id and private.has_signed_consent(s.id)) then
      v_missing := array_append(v_missing, 'your parent or guardian''s approval');
    end if;$n$);
-- Parent: a phone number is welcome, not required. The consent form says "reachable", and we have a verified email.
select private.patch_function('public.complete_onboarding()'::regprocedure,
$o$    if p.phone is null then v_missing := array_append(v_missing, 'a phone number'); end if;
$o$, '');
-- Tutor: free times and the Meet link come next, from the dashboard (see activate_tutor_if_ready).
select private.patch_function('public.complete_onboarding()'::regprocedure,
$o$    if t.meet_url is null then v_missing := array_append(v_missing, 'your Google Meet link'); end if;
    if cardinality(t.availability) = 0 then v_missing := array_append(v_missing, 'your availability'); end if;
$o$, '');

-- No tutor goes live without a way to be booked and a place to meet.
select private.patch_function('private.activate_tutor_if_ready(uuid)'::regprocedure,
$o$  -- Not checked yet (or changed since): the app runs the check and calls back.$o$,
$n$  if t.meet_url is null or cardinality(t.availability) = 0 then return t.status; end if;
  -- Not checked yet (or changed since): the app runs the check and calls back.$n$);
select private.patch_function('public.admin_set_tutor_status(uuid,tutor_status,text)'::regprocedure,
$o$  if p_status in ('paused', 'removed') and coalesce(btrim(p_reason), '') = '' then$o$,
$n$  if p_status = 'active' and t.status = 'pending' and (t.meet_url is null or cardinality(t.availability) = 0) then
    raise exception 'This tutor still needs to add their free times and Google Meet link.' using hint = 'SETUP_PENDING';
  end if;
  if p_status in ('paused', 'removed') and coalesce(btrim(p_reason), '') = '' then$n$);
select private.patch_function('public.tutor_guardian_approve(text,text,text,text,boolean,boolean,boolean)'::regprocedure,
$o$    'needs_review', (select$o$,
$n$    'needs_setup', t.meet_url is null or cardinality(t.availability) = 0, 'needs_review', (select$n$);

-- A tutor's parent has their own inbox too.
select private.patch_function('public.sign_tutor_agreement(text,text,text,text)'::regprocedure,
$o$  if lower(btrim(p_guardian_email)) = v_profile.email then$o$,
$n$  if private.mailbox_key(p_guardian_email) = private.mailbox_key(v_profile.email) then$n$);
select private.patch_function('public.tutor_update_guardian(text,text,text)'::regprocedure,
$o$  if v_email = v_me.email then$o$,
$n$  if private.mailbox_key(v_email) = private.mailbox_key(v_me.email) then$n$);

-- Real tutor profiles stay private until a student's parent has approved.
select private.patch_function('public.list_tutors(uuid[],text,integer,integer,uuid)'::regprocedure,
$o$  where (select auth.uid()) is not null
$o$,
$n$  where (select auth.uid()) is not null
    and not exists (select 1 from public.profiles me where me.id = (select auth.uid()) and me.account_kind = 'student' and me.onboarded_at is null)
$n$);

-- ---------------------------------------------------------------------------
-- 6. Signing in with an emailed code
-- ---------------------------------------------------------------------------
alter table public.email_codes drop constraint email_codes_purpose_check;
alter table public.email_codes add constraint email_codes_purpose_check check (purpose in ('signup', 'reset', 'signin'));
select private.patch_function('public.issue_email_code(text,text,text,text,integer)'::regprocedure,
$o$p_purpose not in ('signup', 'reset')$o$, $n$p_purpose not in ('signup', 'reset', 'signin')$n$);
-- A whole band class signs in from one school network, and codes are now the usual way in: 20 an hour would lock
-- the 21st student out. Each address still gets at most one a minute and 5 an hour.
select private.patch_function('public.issue_email_code(text,text,text,text,integer)'::regprocedure, $o$>= 20) then$o$, $n$>= 100) then$n$);

-- ---------------------------------------------------------------------------
-- 7. The deployed site says which Terms it shows (called by its email job every 2 minutes),
--    so nobody is recorded as accepting a version that wasn't on screen. Only moves forward.
-- ---------------------------------------------------------------------------
create or replace function public.sync_terms_version(p_version text)
returns text language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if p_version !~ '^20[0-9]{2}-[0-9]{2}-v[0-9]$' then raise exception 'Bad version.' using hint = 'BAD_INPUT'; end if;
  update public.app_settings set terms_version = p_version where terms_version < p_version;
  if found then
    insert into public.audit_log (action, target_type, target_id, data)
    values ('settings.terms_version', 'settings', null, jsonb_build_object('version', p_version));
  end if;
  select terms_version into v from public.app_settings;
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function private.mailbox_key(text), private.waiting_for_first_approval(uuid, uuid), private.student_data_needs_consent()
  from public, anon, authenticated;
revoke execute on function public.student_start(text, text, text), public.guardian_approve(text, text, text), public.guardian_set_phone(text, text),
  public.sign_consent_tap(uuid, text), public.tutor_guardian_approve_tap(text, text, text), public.sync_terms_version(text)
  from public, anon, authenticated;
grant execute on function public.student_start(text, text, text), public.sign_consent_tap(uuid, text) to authenticated;
-- The 256-bit token in the link is the credential.
grant execute on function public.guardian_approve(text, text, text), public.guardian_set_phone(text, text), public.tutor_guardian_approve_tap(text, text, text)
  to anon, authenticated;
grant execute on function public.sync_terms_version(text) to service_role;

-- /api/health: this deploy needs these functions, so say when they're here.
create or replace function public.health_check()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'schema', '20261223120000',
    'practice', to_regclass('public.practice_checks') is not null,
    'easy_signup', to_regprocedure('public.guardian_approve(text,text,text)') is not null)
$$;
