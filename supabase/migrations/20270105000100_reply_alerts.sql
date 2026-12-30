-- When a tutor, student or parent answers the program, the admins are emailed that there's an answer.
-- Until now an answer only showed in the console, so an admin who wasn't looking at it never knew.
-- The email never has the text. At most one per conversation every 10 minutes.
-- Run it after the new site is live: the 'staff_reply' email doesn't exist on the old one.
select private.patch_function('public.family_comms_send(uuid,text)'::regprocedure,
  'perform private.read_update_group(auth.uid(), ''staff-comms:'' || p_thread);',
  'perform private.read_update_group(auth.uid(), ''staff-comms:'' || p_thread);
  perform private.notify_admins(''staff_reply'', (select jsonb_build_object(''staff_thread_id'', p_thread,
      ''sender_first'', private.first_name(p.full_name), ''audience'', private.comms_audience(t.student_id, t.family_id, false))
    from public.admin_communication_threads t join public.profiles p on p.id = t.family_id where t.id = p_thread),
    ''staff_reply:'' || p_thread || '':'' || floor(extract(epoch from now()) / 600)::bigint);');
