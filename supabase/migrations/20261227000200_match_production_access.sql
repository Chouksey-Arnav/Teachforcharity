-- ===========================================================================
-- Every database gives the service key exactly what production gives it
--
-- Production's defaults are stricter than a local stack's: there, a new table
-- or function in `public` gives service_role nothing until a migration grants
-- it. So things added since 20261014000200 were open to the service key
-- locally and closed in production, and code relying on that would pass every
-- test and fail on the live site. Nothing did. This closes the gap and the
-- cause: from here on a new table or function needs an explicit grant
-- everywhere. On production this changes nothing.
-- ===========================================================================

revoke select, insert, update, delete on
  public.admin_communication_messages, public.admin_communication_threads, public.form_contacts, public.outreach_campaigns
from service_role;

revoke execute on function
  public.admin_comms_mark_read(uuid), public.admin_comms_messages(uuid), public.admin_comms_reply(uuid, text),
  public.admin_comms_send(uuid, boolean, text), public.admin_comms_student_threads(uuid[]),
  public.admin_comms_students(text, integer, integer), public.admin_comms_thread(uuid), public.admin_comms_threads(integer, integer),
  public.admin_form_contact_add(text, text, text), public.admin_form_contact_delete(uuid), public.admin_form_contacts_import(jsonb),
  public.admin_outreach_count(text, text, uuid), public.admin_outreach_send(text, text, text, integer, text, uuid),
  public.admin_outreach_test(text, text), public.admin_program_board(), public.admin_staff_flag_threads(bigint[]),
  public.family_comms_mark_read(uuid), public.family_comms_messages(uuid), public.family_comms_send(uuid, text), public.family_comms_threads(),
  public.form_contact_unsubscribe(uuid), public.guardian_approve(text, text, text), public.guardian_comms(text),
  public.guardian_set_phone(text, text), public.mark_updates_read(bigint[], text), public.my_updates(integer),
  public.sign_consent_tap(uuid, text), public.student_start(text, text, text), public.tutor_guardian_approve_tap(text, text, text)
from service_role;

alter default privileges for role postgres in schema public revoke select, insert, update, delete on tables from service_role;
alter default privileges for role postgres in schema public revoke execute on functions from service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
