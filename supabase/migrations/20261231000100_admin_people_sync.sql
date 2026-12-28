-- Every admin page counts the same people.
--
-- Before: People listed sign-ins, so a child their parent added (who has no sign-in)
-- was on no tab, while "Everything in one place" counted every row in students,
-- including a test profile left on an account that later became an admin's. One page
-- said 0 students, another 3, and tutors were shown the test profile as a student to ask for.
-- Now there is one rule everywhere: a student is a child on a family account, a tutor is a tutor account.
--
-- Nothing is deleted or emailed, and no function returns new columns, so the live site keeps working before the deploy.

-- ---------------------------------------------------------------------------
-- 1. Everything in one place: the totals are counted from the lists under them
-- ---------------------------------------------------------------------------
do $$
declare v text;
begin
  -- Same views, plus the rule. The rest of each definition is unchanged.
  v := rtrim(pg_get_viewdef('private.board_students'::regclass), E'; \n');
  if v ~* '\mwhere\M[^)]*$' then raise exception 'board_students already has a filter'; end if;
  execute 'create or replace view private.board_students as ' || v || E'\n  where p.role = ''family''';
  v := rtrim(pg_get_viewdef('private.board_tutors'::regclass), E'; \n');
  if v ~* '\mwhere\M[^)]*$' then raise exception 'board_tutors already has a filter'; end if;
  execute 'create or replace view private.board_tutors as ' || v || E'\n  where p.role = ''tutor''';
end $$;

create or replace view private.board_instruments as
  with c as (
    select sub.id, sub.name, sub.family,
      (select count(*) from public.student_subjects ss join private.board_students b on b.student_id = ss.student_id where ss.subject_id = sub.id and b.status <> 'Inactive')::int as students,
      (select count(*) from public.tutor_subjects ts join private.board_tutors b on b.tutor_id = ts.tutor_id where ts.subject_id = sub.id and b.status = 'Ready to teach')::int as tutors,
      (select count(*) from public.tutor_subjects ts join private.board_tutors b on b.tutor_id = ts.tutor_id join public.tutor_profiles tp on tp.user_id = b.tutor_id where ts.subject_id = sub.id and tp.status = 'active')::int as approved,
      (select count(*) from public.tutor_subjects ts join private.board_tutors b on b.tutor_id = ts.tutor_id join public.tutor_profiles tp on tp.user_id = b.tutor_id where ts.subject_id = sub.id and tp.status = 'pending')::int as joining,
      (select count(*) from public.interest_signups i where i.subject_id = sub.id and i.notified_at is null)::int as waitlist
    from public.subjects sub
  )
  select name, initcap(family) as family, students, tutors, joining, waitlist,
    case when tutors > 0 then 'Covered'
         when approved > 0 then 'No open spots'
         when joining > 0 then 'Tutor joining'
         else 'Needs a tutor' end as status
  from c where students + approved + joining + waitlist > 0;

create or replace view private.board_totals as
  select * from (values
    (1, 'Students signed up', (select count(*) from private.board_students where status <> 'Inactive'), 'Middle schoolers with a profile'),
    (2, 'Waivers signed', (select count(*) from private.board_students where status <> 'Inactive' and waiver), 'Students whose parent signed the consent form'),
    (3, 'Tutors signed up', (select count(*) from private.board_tutors where status <> 'Removed'), 'High school volunteers with an account'),
    (4, 'Tutors approved', (select count(*) from private.board_tutors b join public.tutor_profiles tp on tp.user_id = b.tutor_id where tp.status = 'active'), 'Approved by their parent and our checks'),
    (5, 'Students with a tutor', (select count(*) from private.board_students where tutors > 0), 'Working with a tutor now'),
    (6, 'Lessons requested', (select count(*) from private.board_lessons where status = 'Requested'), 'Waiting for a yes'),
    (7, 'Lessons booked', (select count(*) from private.board_lessons where status in ('Booked', 'Waiting for tutor''s log')), 'On the calendar'),
    (8, 'Lessons finished', (select count(*) from private.board_lessons where status in ('Finished', 'Confirmed by family', 'Hours counted')), 'Taught so far'),
    (9, 'Volunteer hours counted', (select round(coalesce(sum(verified_minutes), 0) / 60.0, 1) from private.board_tutors), 'Confirmed by the family and verified'),
    (10, 'Instruments covered', (select count(*) from private.board_instruments where status = 'Covered'), 'At least one tutor with an open spot'),
    (11, 'Instruments needing a tutor', (select count(*) from private.board_instruments where status <> 'Covered' and students + waitlist > 0), 'Students play it, but no tutor has an open spot')
  ) as t(position, label, total, meaning);

revoke all on private.board_students, private.board_tutors, private.board_instruments, private.board_totals from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. People: every account, plus every child whose parent holds the account
-- ---------------------------------------------------------------------------
-- A child's row has the child's own id, the parent's email and no last sign-in.
create or replace function public.admin_people(p_kind text default null, p_search text default null, p_limit integer default 100, p_offset integer default 0)
returns table (id uuid, kind text, full_name text, email text, status text, created_at timestamptz, last_sign_in_at timestamptz, onboarded boolean,
  detail text, lessons integer, open_flags integer, open_reports integer, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_term text := nullif(btrim(regexp_replace(coalesce(p_search, ''), '[%_\\]', '', 'g')), '');
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  return query
  with everyone as (
    select p.id as pid, p.id as account, null::uuid as child, private.person_kind(p) as k, p.full_name as n, p.created_at as joined from public.profiles p
    union all
    select s.id, p.id, s.id, 'student', s.first_name, s.created_at
    from public.students s join public.profiles p on p.id = s.family_id
    where private.person_kind(p) = 'parent'
  ), page as (
    select e.*, count(*) over () as total
    from everyone e
    join public.profiles p on p.id = e.account
    left join public.tutor_profiles tp on tp.user_id = p.id
    where (p_kind is null or e.k = p_kind)
      and (v_term is null or e.n ilike '%' || v_term || '%' or p.full_name ilike '%' || v_term || '%' or p.email ilike '%' || v_term || '%'
           or tp.school ilike '%' || v_term || '%'
           or exists (select 1 from public.students s where (s.id = e.child or (e.child is null and p.role = 'family' and s.family_id = p.id))
                      and (s.first_name ilike '%' || v_term || '%' or s.school ilike '%' || v_term || '%'))
           or exists (select 1 from public.guardians g where g.account_id = p.id and (g.email ilike '%' || v_term || '%' or g.name ilike '%' || v_term || '%')))
    order by e.joined desc, e.pid
    limit least(greatest(coalesce(p_limit, 100), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
  )
  select e.pid, e.k, e.n, p.email,
    case
      when e.child is not null then case when not c.is_active then 'inactive' when private.has_consent(c.id) then 'approved' else 'awaiting parent' end
      when p.role = 'tutor' then tp.status::text
      when p.role = 'family' then case when exists (select 1 from public.students s where s.family_id = p.id and private.has_consent(s.id))
                                       then case when e.k = 'student' then 'approved' else 'consented' end
                                       else case when e.k = 'student' then 'awaiting parent' else 'no consent' end end
      else 'active' end,
    e.joined, case when e.child is null then u.last_sign_in_at end, p.onboarded_at is not null,
    case
      when p.role = 'tutor' then concat_ws(' · ', tp.grade || 'th grade', tp.school,
        (select string_agg(sub.name, ', ' order by sub.name) from public.tutor_subjects ts join public.subjects sub on sub.id = ts.subject_id where ts.tutor_id = p.id))
      when e.k = 'student' then concat_ws(' · ', (select s.grade || 'th grade' from public.students s where s.id = e.child or (e.child is null and s.family_id = p.id) order by s.created_at limit 1),
        (select string_agg(distinct sub.name, ', ' order by sub.name) from public.students s join public.student_subjects ss on ss.student_id = s.id join public.subjects sub on sub.id = ss.subject_id
         where s.id = e.child or (e.child is null and s.family_id = p.id)),
        'Added by ' || case when e.child is not null then coalesce(nullif(p.full_name, ''), 'a parent') end)
      when p.role = 'family' then (select string_agg(s.first_name || coalesce(' (' || s.grade || 'th)', ''), ', ' order by s.created_at, s.id) from public.students s where s.family_id = p.id)
      else null end,
    -- Booked or taught. A request nobody answered, or a cancelled lesson, isn't one.
    (select count(*)::int from public.sessions x where x.status in ('scheduled', 'completed', 'confirmed', 'verified')
       and case when e.child is not null then x.student_id = e.child else x.tutor_id = p.id or x.family_id = p.id end),
    case when e.child is null then (select count(*)::int from public.moderation_flags mf where mf.author_id = p.id and mf.status = 'open') else 0 end,
    (select count(*)::int from public.incidents i where i.status <> 'resolved'
       and case when e.child is not null then i.student_id = e.child
                else i.tutor_id = p.id or i.student_id in (select s.id from public.students s where s.family_id = p.id) end),
    e.total
  from page e
  join public.profiles p on p.id = e.account
  left join auth.users u on u.id = p.id
  left join public.tutor_profiles tp on tp.user_id = p.id
  left join public.students c on c.id = e.child
  order by e.joined desc, e.pid;
end $$;

-- A child has no page of their own: their id opens the parent's, which shows them.
select private.patch_function('public.admin_person(uuid)'::regprocedure,
$o$  select * into p from public.profiles where id = p_id;
  if not found then return null; end if;$o$,
$n$  select * into p from public.profiles where id = coalesce((select s.family_id from public.students s where s.id = p_id), p_id);
  if not found then return null; end if;$n$);

-- ---------------------------------------------------------------------------
-- 3. Home counts them the same way
-- ---------------------------------------------------------------------------
select private.patch_function('public.admin_overview()'::regprocedure,
$o$(select jsonb_object_agg(k, n) from (select private.person_kind(p) k, count(*) n from public.profiles p group by 1) x)$o$,
$n$(select jsonb_object_agg(k, n) from (
        select k, count(*) n from (
          select private.person_kind(p) k from public.profiles p
          union all
          select 'student' from public.students s join public.profiles p on p.id = s.family_id where private.person_kind(p) = 'parent') y group by k) x)$n$);
select private.patch_function('public.admin_overview()'::regprocedure,
$o$(select count(*) from public.students where is_active)$o$,
$n$(select count(*) from private.board_students where status <> 'Inactive')$n$);
select private.patch_function('public.admin_overview()'::regprocedure,
$o$(select count(*) from public.students s where s.is_active and private.has_consent(s.id))$o$,
$n$(select count(*) from private.board_students where status <> 'Inactive' and waiver)$n$);
select private.patch_function('public.admin_overview()'::regprocedure,
$o$(select count(*) from public.students s join public.profiles p on p.id = s.family_id
                                 where p.account_kind = 'student' and not private.has_consent(s.id))$o$,
$n$(select count(*) from private.board_students where status <> 'Inactive' and not waiver)$n$);
select private.patch_function('public.admin_overview()'::regprocedure,
$o$join public.students s on s.id = ss.student_id and s.is_active$o$,
$n$join private.board_students s on s.student_id = ss.student_id and s.status <> 'Inactive'$n$);

-- ---------------------------------------------------------------------------
-- 4. Tutors are only offered children on family accounts
-- ---------------------------------------------------------------------------
select private.patch_function('public.list_students_for_tutor(uuid[],text,integer,integer,uuid)'::regprocedure,
$o$  where s.is_active and f.onboarded_at is not null$o$,
$n$  where s.is_active and f.role = 'family' and f.onboarded_at is not null$n$);

-- ---------------------------------------------------------------------------
-- 5. The database checks itself: shown on Settings & health, and on Home when one fails
-- ---------------------------------------------------------------------------
create function public.admin_data_checks()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_match jsonb;
  v_people int; v_board int; v_matching int;
  t_people int; t_board int; t_matching int;
  v_bad int; v_names text;
  r jsonb := '[]'::jsonb;
begin
  if not private.is_admin() then raise exception 'Admins only.' using hint = 'FORBIDDEN'; end if;
  v_match := public.admin_match_board();

  -- A student who has only just signed up has an account but no profile yet, so only People can show them.
  select coalesce(max(total_count), 0) into v_people from public.admin_people('student', null, 1);
  v_people := v_people - (select count(*) from public.profiles p where private.person_kind(p) = 'student' and not exists (select 1 from public.students s where s.family_id = p.id));
  select count(*) into v_board from private.board_students;
  v_matching := jsonb_array_length(v_match -> 'students') + (select count(*) from private.board_students where status = 'Inactive');
  r := r || jsonb_build_object('key', 'students', 'label', 'Students match on every page', 'ok', v_people = v_board and v_board = v_matching,
    'note', format('People %s · All in one place %s · Match %s', v_people, v_board, v_matching));

  select coalesce(max(total_count), 0) into t_people from public.admin_people('tutor', null, 1);
  select count(*) into t_board from private.board_tutors;
  t_matching := jsonb_array_length(v_match -> 'tutors') + (select count(*) from private.board_tutors where status = 'Removed');
  -- A tutor account with no tutor profile is the next check's to report.
  select count(*) into v_bad from public.profiles p where p.role = 'tutor' and not exists (select 1 from public.tutor_profiles t where t.user_id = p.id);
  r := r || jsonb_build_object('key', 'tutors', 'label', 'Tutors match on every page', 'ok', t_people - v_bad = t_board and t_board = t_matching,
    'note', format('People %s · All in one place %s · Match %s', t_people, t_board, t_matching));
  r := r || jsonb_build_object('key', 'tutor_profiles', 'label', 'Every tutor account has a tutor profile', 'ok', v_bad = 0,
    'note', case when v_bad > 0 then format('%s without one', v_bad) end);

  select count(*) into v_bad from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);
  r := r || jsonb_build_object('key', 'logins', 'label', 'Every sign-in has an account', 'ok', v_bad = 0,
    'note', case when v_bad > 0 then format('%s without one', v_bad) end);

  select count(*), string_agg(b.full_name, ', ' order by b.full_name) into v_bad, v_names
  from private.board_tutors b join public.tutor_profiles t on t.user_id = b.tutor_id where t.status = 'active' and t.guardian_approved_at is null;
  r := r || jsonb_build_object('key', 'tutor_approvals', 'label', 'Every live tutor has their parent’s approval', 'ok', v_bad = 0, 'note', v_names);

  select count(*) into v_bad from public.sessions x where x.status in ('pending', 'scheduled') and x.start_at > now() and not private.has_consent(x.student_id);
  r := r || jsonb_build_object('key', 'lesson_waivers', 'label', 'Every upcoming lesson has a signed waiver', 'ok', v_bad = 0,
    'note', case when v_bad > 0 then format('%s without one', v_bad) end);

  select string_agg(t, ', ' order by t) into v_names
  from unnest(array['profiles', 'tutor_profiles', 'tutor_subjects', 'tutor_guardian_links', 'students', 'student_subjects', 'guardians', 'consents',
                    'teacherships', 'tutor_offers', 'sessions', 'messages', 'incidents', 'moderation_flags', 'contact_messages', 'email_outbox']) t
  where not exists (select 1 from pg_catalog.pg_trigger g where g.tgrelid = to_regclass('public.' || t) and g.tgname = 'admin_live_ping' and g.tgenabled <> 'D');
  r := r || jsonb_build_object('key', 'live_updates', 'label', 'Changes reach this console live', 'ok', v_names is null,
    'note', case when v_names is not null then 'Not watched: ' || v_names end);

  -- Not a fault: left out of every count, and worth knowing about.
  select string_agg(format('%s (on %s)', s.first_name, p.email), ', ' order by s.created_at) into v_names
  from public.students s join public.profiles p on p.id = s.family_id where p.role <> 'family';
  if v_names is not null then
    r := r || jsonb_build_object('key', 'test_profiles', 'label', 'Student profiles that aren’t counted, because their account isn’t a family’s', 'ok', true, 'note', v_names);
  end if;
  return r;
end $$;
revoke execute on function public.admin_data_checks() from public, anon;
grant execute on function public.admin_data_checks() to authenticated, service_role;
