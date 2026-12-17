-- Admin outreach, small additions (needs 20261215000100_admin_gate_outreach.sql)
--
-- 1. admin_outreach_test: send a test copy of an email only to the signed-in
--    admin's own address, before sending it to anyone else.
-- 2. admin_form_contact_add: add one person by email from the console, for
--    someone who signed up outside the Google Form (marked source 'manual').

create function public.admin_outreach_test(p_subject text, p_body text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_subject text := btrim(coalesce(p_subject, '')); v_body text := btrim(coalesce(p_body, '')); v_email text;
begin
  if not private.is_admin() or auth.uid() is null then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  if char_length(v_subject) not between 1 and 150 or char_length(v_body) not between 1 and 5000 then
    raise exception 'Write a subject (up to 150 characters) and a message (up to 5,000).' using hint = 'BAD_INPUT'; end if;
  select email into v_email from public.profiles where id = auth.uid();
  if coalesce(v_email, '') = '' then raise exception 'Your admin account has no email address.' using hint = 'NOT_FOUND'; end if;
  perform pg_advisory_xact_lock(hashtextextended('outreach-test:' || auth.uid()::text, 0));
  if (select count(*) from public.audit_log where actor_id = auth.uid() and action = 'outreach.test' and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'That’s 20 test emails this hour. Please wait a bit.' using hint = 'RATE_LIMIT'; end if;
  -- No dedupe key: each press sends a fresh copy. The test flag keeps the unsubscribe link out.
  perform private.enqueue_email(v_email, null, 'form_outreach',
    jsonb_build_object('subject', v_subject, 'body', v_body, 'name', 'Test', 'test', true));
  perform private.audit('outreach.test', 'outreach', null, '{}');
  return v_email;
end $$;

create function public.admin_form_contact_add(p_email text, p_name text default null, p_form text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if not private.is_admin() or auth.uid() is null then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  -- Keep the original sign-up date of someone already on the list: a null date leaves it as it was.
  v := private.form_contact_upsert(p_email, p_name, p_form,
    case when exists (select 1 from public.form_contacts c where c.email = lower(btrim(coalesce(p_email, '')))) then null else now() end,
    '{}'::jsonb, 'manual');
  if v = 'skipped' then raise exception 'That isn’t a valid email address.' using hint = 'BAD_INPUT'; end if;
  perform private.audit('outreach.contact_added', 'form_contacts', null, jsonb_build_object('result', v));
  return v;
end $$;

revoke execute on function public.admin_outreach_test(text, text), public.admin_form_contact_add(text, text, text) from public, anon;
grant execute on function public.admin_outreach_test(text, text), public.admin_form_contact_add(text, text, text) to authenticated;
