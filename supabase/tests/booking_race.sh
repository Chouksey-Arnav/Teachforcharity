#!/usr/bin/env bash
# Many people booking at the same instant, on real parallel connections (the .sql suites use one connection).
# Local database only. Creates its own @v12race.test accounts and removes them at the end.
#   bash supabase/tests/booking_race.sh
set -euo pipefail
URL="${LOCAL_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$URL" in *127.0.0.1*|*localhost*) ;; *) echo "Refusing to run against a database that isn't local."; exit 1;; esac
q() { psql "$URL" -qAtX -v ON_ERROR_STOP=1 "$@"; }
TMP=$(mktemp -d)
# Families booking by themselves is off by default (the admin matches): on for this test, put back at the end.
WAS=$(q -c "select self_matching from public.app_settings")
cleanup() {
  q -c "update public.app_settings set self_matching = '$WAS'" >/dev/null 2>&1 || true
  q >/dev/null 2>&1 <<'SQL' || true
set session_replication_role = replica;
create temp table u as select id, email from auth.users where email like '%@v12race.test';
delete from public.session_events where session_id in (select id from public.sessions where tutor_id in (select id from u));
delete from public.messages where thread_id in (select id from public.threads where tutor_id in (select id from u));
delete from public.sessions where tutor_id in (select id from u);
delete from public.lesson_series where tutor_id in (select id from u);
delete from public.teacherships where tutor_id in (select id from u);
delete from public.threads where tutor_id in (select id from u);
delete from public.consents where family_id in (select id from u);
delete from public.student_subjects where student_id in (select id from public.students where family_id in (select id from u));
delete from public.students where family_id in (select id from u);
delete from public.tutor_subjects where tutor_id in (select id from u);
delete from public.tutor_verifications where tutor_id in (select id from u);
delete from public.tutor_profiles where user_id in (select id from u);
delete from public.updates where user_id in (select id from u);
delete from public.email_outbox where to_email in (select email from u);
delete from public.profiles where id in (select id from u);
delete from auth.users where id in (select id from u);
SQL
  rm -r "$TMP"
}
trap cleanup EXIT
q -c "update public.app_settings set self_matching = true" >/dev/null
fail() { echo "FAIL $1"; exit 1; }

# One tutor with room for 2 students, free every evening, and 8 families.
q >/dev/null <<'SQL'
do $$
declare t uuid := gen_random_uuid(); f uuid; s uuid; clar uuid; i int;
begin
  select id into clar from public.subjects where slug = 'clarinet';
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values (t, 'tutor@v12race.test', 'authenticated', 'authenticated', '{"role":"tutor","full_name":"Race Tutor"}');
  insert into public.tutor_subjects (tutor_id, subject_id, own_level, years_playing, top_ensemble, teach_levels) values (t, clar, 'advanced', 5, 'school', '{beginner}');
  update public.profiles set onboarded_at = now() where id = t;
  update public.tutor_profiles set status = 'active', meet_url = 'https://meet.google.com/abc-defg-hij', max_students = 2, session_minutes = '{30}',
    availability = array(select d || '_' || x from unnest('{mon,tue,wed,thu,fri,sat,sun}'::text[]) d, unnest('{early_evening,evening}'::text[]) x) where user_id = t;
  for i in 1..8 loop
    f := gen_random_uuid();
    insert into auth.users (id, email, aud, role, raw_user_meta_data) values (f, 'f' || i || '@v12race.test', 'authenticated', 'authenticated', '{"role":"family","full_name":"Race Parent"}');
    insert into public.students (family_id, first_name, grade) values (f, 'Racer' || i, 7) returning id into s;
    insert into public.student_subjects (student_id, subject_id, level, has_instrument) values (s, clar, 'beginner', true);
    insert into public.consents (family_id, student_id, version, guardian_name, guardian_relationship, guardian_phone, ack_online_only, ack_no_recording, ack_reachable, ack_incident_process, ack_free_no_payment, ack_messaging_monitoring, signature)
      values (f, s, (select consent_version from public.app_settings), 'Race Parent', 'Mother', '919-555-0100', true, true, true, true, true, true, 'Race Parent');
  end loop;
end $$;
SQL
TUTOR=$(q -c "select id from auth.users where email = 'tutor@v12race.test'")
CLAR=$(q -c "select id from public.subjects where slug = 'clarinet'")
AT() { echo "((current_date + $1)::timestamp + time '$2') at time zone 'America/New_York'"; }

# as USER SQL OUTFILE: one connection, signed in as that person.
as() {
  psql "$URL" -qAtX >"$3" 2>&1 <<SQL || true
begin;
select set_config('request.jwt.claims', '{"sub":"$1","role":"authenticated"}', true) \g /dev/null
set local role authenticated;
$2
commit;
SQL
}
fam() { q -c "select id from auth.users where email = 'f$1@v12race.test'"; }
stu() { q -c "select s.id from public.students s join auth.users u on u.id = s.family_id where u.email = 'f$1@v12race.test'"; }
for i in 1 2 3 4 5 6 7 8; do F[$i]=$(fam $i); S[$i]=$(stu $i); done
deadlocks() { ! grep -il "deadlock" "$TMP"/* ; }

# 1. Eight families ask one new tutor at once: only the allowed number of requests gets through.
for i in 1 2 3 4 5 6 7 8; do as "${F[$i]}" "select 'OK', public.book_lesson('${S[$i]}', '$TUTOR', '$CLAR', $(AT $((i % 4 + 3)) 17:00), 30);" "$TMP/ask$i" & done; wait
deadlocks || fail "deadlock while requesting"
ASKED=$(q -c "select count(*) from public.sessions where tutor_id = '$TUTOR' and status = 'pending'")
[ "$ASKED" = 3 ] || { cat "$TMP"/ask*; fail "expected 3 open requests, got $ASKED"; }
echo "ok  8 requests at once: 3 kept, the rest politely refused"

# 2. The tutor accepts all of them at once from several tabs, with only 2 places, while families keep asking.
mapfile -t IDS < <(q -c "select id from public.sessions where tutor_id = '$TUTOR' and status = 'pending'")
n=0; for id in "${IDS[@]}"; do for tab in 1 2; do n=$((n+1)); as "$TUTOR" "select 'OK', public.respond_session('$id', 'accept');" "$TMP/acc$n" & done; done
for i in 1 2 3 4 5 6 7 8; do as "${F[$i]}" "select 'OK', public.book_lesson('${S[$i]}', '$TUTOR', '$CLAR', $(AT 9 18:00), 30);" "$TMP/mix$i" & done; wait
deadlocks || fail "deadlock while accepting"
SEATS=$(q -c "select count(*) from public.teacherships where tutor_id = '$TUTOR' and status = 'active'")
[ "$SEATS" = 2 ] || fail "2 places, but $SEATS students were taken"
MAILS=$(q -c "select count(*) from public.email_outbox where template = 'session_booked' and to_email = 'tutor@v12race.test'")
BOOKED=$(q -c "select count(*) from public.sessions where tutor_id = '$TUTOR' and status = 'scheduled'")
[ "$MAILS" = "$BOOKED" ] || fail "$BOOKED lessons booked but $MAILS booking emails"
echo "ok  accepting in several tabs at once: 2 places, 2 students, one email per booking"

# 3. Both of the tutor's students grab the same open time at the same instant (instant booking).
mapfile -t MINE < <(q -c "select t.family_id || ' ' || t.student_id from public.teacherships t where t.tutor_id = '$TUTOR' and t.status = 'active'")
q -c "update public.sessions set status = 'cancelled' where tutor_id = '$TUTOR' and status = 'pending'"
n=0; for r in "${MINE[@]}"; do for tab in 1 2 3; do n=$((n+1)); as "${r% *}" "select 'OK', public.book_lesson('${r#* }', '$TUTOR', '$CLAR', $(AT 12 18:00), 30);" "$TMP/grab$n" & done; done; wait
deadlocks || fail "deadlock while grabbing a time"
GOT=$(q -c "select count(*) from public.sessions where tutor_id = '$TUTOR' and status = 'scheduled' and start_at = $(AT 12 18:00)")
[ "$GOT" = 1 ] || { cat "$TMP"/grab*; fail "the same time was booked $GOT times"; }
echo "ok  6 clicks on the same time: booked once"

# 4. A family cancels in the same moment the tutor moves the lesson.
ID=$(q -c "select id from public.sessions where tutor_id = '$TUTOR' and status = 'scheduled' and start_at = $(AT 12 18:00)")
FAM=$(q -c "select family_id from public.sessions where id = '$ID'")
as "$FAM" "select 'OK', public.cancel_session('$ID');" "$TMP/end1" & as "$TUTOR" "select 'OK', public.move_lesson('$ID', $(AT 13 18:00), 30);" "$TMP/end2" & as "$FAM" "select 'OK', public.cancel_session('$ID');" "$TMP/end3" & wait
deadlocks || fail "deadlock while cancelling"
[ "$(q -c "select status from public.sessions where id = '$ID'")" = cancelled ] || fail "the lesson survived a cancel"
[ "$(cat "$TMP"/end1 "$TMP"/end3 | grep -c '^OK')" = 1 ] || fail "a lesson was cancelled twice"
echo "ok  cancel and move at once: cancelled once"

# Every refusal must be one of our own friendly messages, never a raw database error.
if grep -hE "^(ERROR|FATAL)" "$TMP"/* | grep -iE "violates|syntax|permission|null value|column|relation|canceling|could not"; then fail "a raw database error reached a person"; fi
echo "ALL BOOKING RACE TESTS PASSED. Refusals people would have seen:"
grep -hE "^ERROR" "$TMP"/* | sort | uniq -c
