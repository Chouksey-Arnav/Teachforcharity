-- A whole band class on one school network can each make a link to text their parent.
-- Everyone on a school's Wi-Fi looks like one device, so the 11th student in an hour was refused.
-- Making a link sends nothing, so 60 an hour is safe. Invitations we email ourselves keep their limit of 10,
-- and links no longer use it up. Order doesn't matter: the site isn't involved.
select private.patch_function('public.create_parent_invite_link(text,text,text)'::regprocedure,
  $o$  -- Shares the email invitations' limit: ten a device an hour.
  if p_ip_hash is not null and (select count(*) from public.parent_invites
      where ip_hash = p_ip_hash and last_sent_at > now() - interval '1 hour') >= 10 then$o$,
  $n$  -- Sixty a network an hour: a class signing up together shares one address.
  if p_ip_hash is not null and (select count(*) from public.parent_invites
      where ip_hash = p_ip_hash and last_sent_at > now() - interval '1 hour') >= 60 then$n$);
select private.patch_function('public.request_parent_invite(text,text,text,text)'::regprocedure,
  $o$      where ip_hash = p_ip_hash and last_sent_at > now() - interval '1 hour') >= 10 then$o$,
  $n$      where ip_hash = p_ip_hash and parent_email is not null and last_sent_at > now() - interval '1 hour') >= 10 then$n$);
