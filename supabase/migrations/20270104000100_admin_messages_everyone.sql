-- The admin can write to every person, one at a time:
--   * a parent with an account, even before their child is approved (they read and answer on the site);
--   * a parent without one (a tutor's parent, or the parent of a student with their own account), by email.
--     The child never sees that conversation.
-- Alerts about a program message now open that conversation.
-- Safe to run before the new site is live: the old site keeps working.

-- ---------------------------------------------------------------------------
-- 1. A conversation can be with the parent instead of the account's owner
-- ---------------------------------------------------------------------------
alter table public.admin_communication_threads add column to_guardian boolean not null default false;
comment on column public.admin_communication_threads.to_guardian is 'Emails to the parent of this account''s owner. The owner (a child) must never see it.';
alter table public.admin_communication_threads drop constraint admin_communication_threads_student_id_family_id_key;
alter table public.admin_communication_threads add constraint admin_communication_threads_person_key unique (student_id, family_id, to_guardian);
drop index public.admin_communication_threads_tutor_idx;
create unique index admin_communication_threads_account_idx on public.admin_communication_threads (family_id, to_guardian) where student_id is null;
select private.patch_function('public.admin_comms_send(uuid,boolean,text)'::regprocedure,
  'on conflict(student_id, family_id) do update', 'on conflict(student_id, family_id, to_guardian) do update');
select private.patch_function('public.admin_comms_student_threads(uuid[])'::regprocedure,
  'where t.student_id = any(p_students)', 'where t.student_id = any(p_students) and not t.to_guardian');

-- May the program and this account write to each other in this conversation right now?
-- With no student it's about the account itself: a tutor's, or a parent's. Never a student's own.
create or replace function private.comms_open(p_student uuid, p_account uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_student is null
    then exists (select 1 from public.tutor_profiles t join public.profiles p on p.id = t.user_id
                 where t.user_id = p_account and p.role = 'tutor' and t.status <> 'removed')
      or exists (select 1 from public.profiles p where p.id = p_account and p.role = 'family' and p.account_kind = 'parent')
    else private.comms_eligible(p_student) and exists (select 1 from public.students s where s.id = p_student and s.family_id = p_account) end
$$;

-- The parent behind a tutor's account (no student given) or a student's own account. No row: nobody to email.
create function private.comms_guardian(p_student uuid, p_account uuid)
returns table(name text, email text, child text) language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(t.guardian_name), ''), 'Parent'), t.guardian_email, p.full_name
    from public.tutor_profiles t join public.profiles p on p.id = t.user_id
    where p_student is null and t.user_id = p_account and p.role = 'tutor' and t.status <> 'removed' and coalesce(btrim(t.guardian_email), '') <> ''
  union all
  select g.name, g.email, s.first_name
    from public.guardians g join public.students s on s.id = g.student_id and s.family_id = g.account_id join public.profiles p on p.id = g.account_id
    where s.id = p_student and g.account_id = p_account and s.is_active and p.role = 'family' and p.account_kind = 'student'
$$;
revoke execute on function private.comms_guardian(uuid, uuid) from public, anon, authenticated;

create function private.comms_can_send(p_student uuid, p_account uuid, p_guardian boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_guardian then exists (select 1 from private.comms_guardian(p_student, p_account)) else private.comms_open(p_student, p_account) end
$$;
revoke execute on function private.comms_can_send(uuid, uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Everyone the admin can write to
-- ---------------------------------------------------------------------------
-- audience and id are what admin_message_send() takes. grp is where the console lists them.
create function public.admin_comms_people()
returns table(grp text, audience text, id uuid, name text, about text, email text, can_message boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  return query
  select 'tutors', 'tutor', p.id, p.full_name, null::text, p.email, true
    from public.tutor_profiles t join public.profiles p on p.id = t.user_id where private.comms_open(null, t.user_id) and p.role = 'tutor'
  union all
  select 'parents', 'tutor_parent', t.user_id, g.name, g.child, g.email, true
    from public.tutor_profiles t cross join lateral private.comms_guardian(null, t.user_id) g
  union all
  -- A student's own account, or a parent's about one child.
  select case when p.account_kind = 'student' then 'students' else 'parents' end, 'family', s.id,
      case when p.account_kind = 'student' then s.first_name else p.full_name end, case when p.account_kind = 'student' then null else s.first_name end,
      p.email, private.comms_open(s.id, p.id)
    from public.students s join public.profiles p on p.id = s.family_id
    where s.is_active and p.role = 'family' and (p.account_kind = 'student' or private.comms_open(s.id, p.id))
  union all
  -- A parent's account when no child of theirs is approved yet.
  select 'parents', 'parent', p.id, p.full_name, null, p.email, true
    from public.profiles p
    where p.role = 'family' and p.account_kind = 'parent'
      and not exists (select 1 from public.students s where s.family_id = p.id and private.comms_open(s.id, p.id))
  union all
  select 'parents', 'student_parent', s.id, g.name, g.child, g.email, true
    from public.students s cross join lateral private.comms_guardian(s.id, s.family_id) g;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Conversations say who they're with
-- ---------------------------------------------------------------------------
create function private.comms_audience(p_student uuid, p_account uuid, p_guardian boolean)
returns text language sql stable security definer set search_path = '' as $$
  select case when p_guardian then case when p_student is null then 'tutor_parent' else 'student_parent' end
    when p.role = 'tutor' then 'tutor' when p.account_kind = 'student' then 'student' else 'parent' end
  from public.profiles p where p.id = p_account
$$;
revoke execute on function private.comms_audience(uuid, uuid, boolean) from public, anon, authenticated;

-- family_name is who the conversation is with; student_name is who it's about, if anyone.
drop function public.admin_comms_threads(int, int);
create function public.admin_comms_threads(p_limit int default 100, p_offset int default 0)
returns table(thread_id uuid, student_id uuid, student_name text, family_name text, last_message_at timestamptz, last_body text, unread_admin boolean, total_count bigint, audience text)
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  return query select t.id,s.id,case when t.to_guardian then coalesce(s.first_name,p.full_name) else s.first_name end,
    case when t.to_guardian then coalesce(g.name,'Parent') else p.full_name end,m.created_at,m.body,
    exists(select 1 from public.admin_communication_messages x where x.thread_id=t.id and x.sender_side='family' and (t.admin_read_at is null or x.created_at > t.admin_read_at)), count(*) over(),
    private.comms_audience(t.student_id,t.family_id,t.to_guardian)
    from public.admin_communication_threads t left join public.students s on s.id=t.student_id join public.profiles p on p.id=t.family_id
    left join lateral private.comms_guardian(t.student_id,t.family_id) g on t.to_guardian
    join lateral (select x.body,x.created_at from public.admin_communication_messages x where x.thread_id=t.id order by x.created_at desc,x.id desc limit 1) m on true
    order by m.created_at desc,t.id limit least(greatest(coalesce(p_limit,100),1),100) offset greatest(coalesce(p_offset,0),0);
end $$;

drop function public.admin_comms_thread(uuid);
create function public.admin_comms_thread(p_thread uuid)
returns table(thread_id uuid, student_id uuid, student_name text, family_name text, last_message_at timestamptz, last_body text, unread_admin boolean, can_reply boolean, audience text, contact text)
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  return query select t.id,s.id,case when t.to_guardian then coalesce(s.first_name,p.full_name) else s.first_name end,
    case when t.to_guardian then coalesce(g.name,'Parent') else p.full_name end,m.created_at,m.body,
    exists(select 1 from public.admin_communication_messages x where x.thread_id=t.id and x.sender_side='family' and (t.admin_read_at is null or x.created_at > t.admin_read_at)),
    private.comms_can_send(t.student_id, t.family_id, t.to_guardian), private.comms_audience(t.student_id,t.family_id,t.to_guardian),
    case when t.to_guardian then g.email else p.email end
    from public.admin_communication_threads t left join public.students s on s.id=t.student_id join public.profiles p on p.id=t.family_id
    left join lateral private.comms_guardian(t.student_id,t.family_id) g on t.to_guardian
    join lateral (select x.body,x.created_at from public.admin_communication_messages x where x.thread_id=t.id order by x.created_at desc,x.id desc limit 1) m on true
    where t.id=p_thread;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Sending
-- ---------------------------------------------------------------------------
drop function private.comms_deliver(uuid, uuid, text);
-- One message to one conversation. To an account: saved, in their Updates, and emailed without the text
-- (a tutor's parent gets a copy with it). To a parent without an account: saved, and emailed with the text.
create function private.comms_deliver(p_student uuid, p_account uuid, p_body text, p_guardian boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_thread uuid; p public.profiles; t public.tutor_profiles; v_message uuid; v_name text; g record;
begin
  select id into v_thread from public.admin_communication_threads
    where family_id = p_account and student_id is not distinct from p_student and to_guardian = p_guardian;
  if v_thread is null then
    insert into public.admin_communication_threads (student_id, family_id, to_guardian) values (p_student, p_account, p_guardian)
      on conflict do nothing returning id into v_thread;
    if v_thread is null then
      select id into v_thread from public.admin_communication_threads
        where family_id = p_account and student_id is not distinct from p_student and to_guardian = p_guardian;
    end if;
  end if;
  insert into public.admin_communication_messages (thread_id, sender_id, sender_side, body)
    values (v_thread, auth.uid(), 'admin', p_body) returning id into v_message;
  if p_guardian then
    -- Nothing here may reach the child: no update, no email to their address.
    select * into g from private.comms_guardian(p_student, p_account);
    perform private.enqueue_email(g.email, g.name, 'staff_message', jsonb_build_object(
      'recipient_first', private.first_name(g.name), 'guardian', true, 'direct', true, 'child_first', private.first_name(g.child), 'body', p_body),
      'staff_message_parent:' || v_message);
    return;
  end if;
  select * into p from public.profiles where id = p_account;
  select first_name into v_name from public.students where id = p_student;
  perform private.add_update(p_account, 'message', jsonb_build_object('sender_name', 'Teach for a Cause', 'student_name', v_name, 'staff', true, 'staff_thread_id', v_thread),
    'staff-comms:' || v_thread, false, false);
  if p.email_notifications then
    -- At most one email per conversation every 10 minutes.
    perform private.enqueue_email(p.email, p.full_name, 'staff_message', jsonb_build_object(
      'recipient_first', private.first_name(p.full_name), 'student_name', v_name, 'staff_thread_id', v_thread),
      'staff_message:' || v_thread || ':' || floor(extract(epoch from now()) / 600)::bigint);
  end if;
  if p.role = 'tutor' then
    select * into t from public.tutor_profiles where user_id = p_account;
    perform private.enqueue_email(t.guardian_email, t.guardian_name, 'staff_message', jsonb_build_object(
      'recipient_first', private.first_name(t.guardian_name), 'guardian', true, 'tutor_first', private.first_name(p.full_name), 'body', p_body),
      'staff_message_copy:' || v_message);
  end if;
end $$;
revoke execute on function private.comms_deliver(uuid, uuid, text, boolean) from public, anon, authenticated;

-- p_audience, one person: 'family' (p_id is a student), 'tutor' or 'parent' (an account), 'tutor_parent' (a tutor),
-- 'student_parent' (a student), 'thread' (a conversation). Everyone, with no p_id: 'families' or 'tutors'.
create or replace function public.admin_message_send(p_audience text, p_id uuid, p_body text)
returns int language plpgsql security definer set search_path = '' as $$
declare v_body text := btrim(coalesce(p_body, '')); r record; n int := 0;
begin
  if not private.is_admin() or auth.uid() is null then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  if char_length(v_body) not between 1 and 800 then
    raise exception 'Write a message of up to 800 characters.' using hint = 'BAD_INPUT'; end if;
  if coalesce(p_audience, '') not in ('family', 'tutor', 'parent', 'tutor_parent', 'student_parent', 'thread', 'families', 'tutors')
     or (p_audience in ('families', 'tutors')) <> (p_id is null) then
    raise exception 'Choose who to message.' using hint = 'BAD_INPUT'; end if;
  perform pg_advisory_xact_lock(hashtextextended('comms:' || auth.uid()::text, 0));
  if (select count(*) from public.audit_log where actor_id = auth.uid() and action = 'comms.admin_send' and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Please wait before sending more messages.' using hint = 'RATE_LIMIT'; end if;
  for r in
    select * from (
      select s.id as student, s.family_id as account, p_audience = 'student_parent' as guardian from public.students s
        where p_audience = 'families' or (p_audience in ('family', 'student_parent') and s.id = p_id)
      union all
      select null, t.user_id, p_audience = 'tutor_parent' from public.tutor_profiles t
        where p_audience = 'tutors' or (p_audience in ('tutor', 'tutor_parent') and t.user_id = p_id)
      union all
      select null, p.id, false from public.profiles p where p_audience = 'parent' and p.id = p_id and p.role = 'family'
      union all
      select t.student_id, t.family_id, t.to_guardian from public.admin_communication_threads t where p_audience = 'thread' and t.id = p_id
    ) x where private.comms_can_send(x.student, x.account, x.guardian)
  loop
    perform private.comms_deliver(r.student, r.account, v_body, r.guardian);
    n := n + 1;
  end loop;
  if n = 0 and p_id is not null then
    raise exception 'This person can''t be messaged right now. A parent may still need to approve.' using hint = 'NOT_FOUND'; end if;
  perform private.audit('comms.admin_send', 'communication', coalesce(p_id::text, p_audience), jsonb_build_object('recipients', n, 'audience', p_audience));
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 5. The account's own side never includes the conversation with their parent
-- ---------------------------------------------------------------------------
create or replace function public.family_comms_threads()
returns table(thread_id uuid, student_name text, last_message_at timestamptz, last_body text, unread boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in required.' using hint = 'FORBIDDEN'; end if;
  return query select t.id,s.first_name,m.created_at,m.body,
    exists(select 1 from public.admin_communication_messages x where x.thread_id=t.id and x.sender_side='admin' and (t.family_read_at is null or x.created_at > t.family_read_at))
    from public.admin_communication_threads t left join public.students s on s.id=t.student_id
    join lateral (select x.body,x.created_at from public.admin_communication_messages x where x.thread_id=t.id order by x.created_at desc,x.id desc limit 1) m on true
    where t.family_id=auth.uid() and not t.to_guardian and private.comms_open(t.student_id, t.family_id)
    order by m.created_at desc,t.id;
end $$;

select private.patch_function('public.family_comms_messages(uuid)'::regprocedure,
  't.family_id=auth.uid() and private.comms_open', 't.family_id=auth.uid() and not t.to_guardian and private.comms_open');
select private.patch_function('public.family_comms_mark_read(uuid)'::regprocedure,
  't.family_id=auth.uid() and private.comms_open', 't.family_id=auth.uid() and not t.to_guardian and private.comms_open');
select private.patch_function('public.family_comms_send(uuid,text)'::regprocedure,
  't.family_id=auth.uid() and private.comms_open', 't.family_id=auth.uid() and not t.to_guardian and private.comms_open');
-- With no student it used to be a tutor for sure. Now it can be a parent, who gets the family's message rules.
select private.patch_function('public.family_comms_send(uuid,text)'::regprocedure,
  'select t.student_id is null into v_tutor from public.admin_communication_threads t',
  'select exists (select 1 from public.profiles p where p.id = t.family_id and p.role = ''tutor'') into v_tutor from public.admin_communication_threads t');

revoke all on function public.admin_comms_people(), public.admin_comms_threads(int, int), public.admin_comms_thread(uuid) from public, anon;
grant execute on function public.admin_comms_people(), public.admin_comms_threads(int, int), public.admin_comms_thread(uuid) to authenticated;
