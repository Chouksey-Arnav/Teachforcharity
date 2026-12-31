-- A class on one school network can all text their parents a link; emailing strangers from one address stays limited.
--   Success looks like:  ERROR: ALL V28 TESTS PASSED (rolled back): ...
do $test$
declare ip text := repeat('8', 64); hint text; n int;
begin
  for i in 1..60 loop perform public.create_parent_invite_link('Kid', null, ip); end loop;
  begin perform public.create_parent_invite_link('Kid', null, ip); hint := 'none';
  exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint <> 'RATE_LIMIT' then raise exception 'FAIL links have no limit (%)', hint; end if;
  -- The class's links don't use up the emailed invitations.
  for i in 1..10 loop perform public.request_parent_invite('Kid', 'v28-' || i || '@example.test', ip); end loop;
  begin perform public.request_parent_invite('Kid', 'v28-11@example.test', ip); hint := 'none';
  exception when others then get stacked diagnostics hint = pg_exception_hint; end;
  if hint <> 'RATE_LIMIT' then raise exception 'FAIL emails have no limit (%)', hint; end if;
  select count(*) into n from public.email_outbox where template = 'parent_invite' and to_email like 'v28-%';
  if n <> 10 then raise exception 'FAIL % emails', n; end if;
  raise exception 'ALL V28 TESTS PASSED (rolled back): 60 links, 10 emails a network an hour';
end $test$;
