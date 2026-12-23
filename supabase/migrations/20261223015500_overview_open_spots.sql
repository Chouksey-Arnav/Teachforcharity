-- The overview counted a tutor who is full, or not taking students, as "ready", so an instrument could look
-- covered while no family could book. It also counted instruments nobody is waiting for as "needing a tutor".
-- Same columns as before, so the overview views and the admin page keep working.

create or replace view private.board_instruments as
  with c as (
    select sub.id, sub.name, sub.family,
      (select count(*) from public.student_subjects ss join public.students s on s.id = ss.student_id where ss.subject_id = sub.id and s.is_active)::int as students,
      (select count(*) from public.tutor_subjects ts join private.board_tutors b on b.tutor_id = ts.tutor_id where ts.subject_id = sub.id and b.status = 'Ready to teach')::int as tutors,
      (select count(*) from public.tutor_subjects ts join public.tutor_profiles tp on tp.user_id = ts.tutor_id where ts.subject_id = sub.id and tp.status = 'active')::int as approved,
      (select count(*) from public.tutor_subjects ts join public.tutor_profiles tp on tp.user_id = ts.tutor_id where ts.subject_id = sub.id and tp.status = 'pending')::int as joining,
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
    (1, 'Students signed up', (select count(*) from public.students where is_active), 'Middle schoolers with a profile'),
    (2, 'Waivers signed', (select count(*) from public.students s where s.is_active and private.has_consent(s.id)), 'Parents who signed the consent form'),
    (3, 'Tutors signed up', (select count(*) from public.tutor_profiles where status <> 'removed'), 'High school volunteers with an account'),
    (4, 'Tutors approved', (select count(*) from public.tutor_profiles where status = 'active'), 'Approved by their parent and our checks'),
    (5, 'Students with a tutor', (select count(distinct student_id) from public.teacherships where status = 'active'), 'Working with a tutor now'),
    (6, 'Lessons requested', (select count(*) from public.sessions where status = 'pending' and start_at > now()), 'Waiting for a yes'),
    (7, 'Lessons booked', (select count(*) from public.sessions where status = 'scheduled'), 'On the calendar'),
    (8, 'Lessons finished', (select count(*) from public.sessions where status in ('completed', 'confirmed', 'verified')), 'Taught so far'),
    (9, 'Volunteer hours counted', (select round(coalesce(sum(duration_minutes), 0) / 60.0, 1) from public.sessions where status = 'verified'), 'Confirmed by the family and verified'),
    (10, 'Instruments covered', (select count(*) from private.board_instruments where status = 'Covered'), 'At least one tutor with an open spot'),
    (11, 'Instruments needing a tutor', (select count(*) from private.board_instruments where status <> 'Covered' and students + waitlist > 0), 'Students play it, but no tutor has an open spot')
  ) as t(position, label, total, meaning);

revoke all on private.board_instruments, private.board_totals from public, anon, authenticated, service_role;
