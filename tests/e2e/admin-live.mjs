// The admin console's live channel, against the real local Realtime server.
// No browser needed: it signs in with supabase-js the way the console does.
//   - a two-factor admin joins "admin:live" and hears a change the moment it lands
//   - the ping says which table changed and nothing else
//   - a family account, and an admin without two-factor, are refused at join
//
// Needs the local stack, cleanup.sql + setup.sql, and NEXT_PUBLIC_SUPABASE_ANON_KEY
// set to the local publishable key:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=... node tests/e2e/admin-live.mjs
import { createClient } from "@supabase/supabase-js";
import { PW, sql, step, totp } from "./common.mjs";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
expect(KEY, "set NEXT_PUBLIC_SUPABASE_ANON_KEY to the local publishable key");
const client = () => createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });

/** Joins admin:live and resolves with the join status and a queue of pings. */
async function join(sb) {
  const { data } = await sb.auth.getSession();
  await sb.realtime.setAuth(data.session.access_token);
  const pings = [];
  const status = await new Promise((resolve) => {
    const t = setTimeout(() => resolve("TIMED_OUT"), 15000);
    sb.channel("admin:live", { config: { private: true } })
      .on("broadcast", { event: "change" }, ({ payload }) => pings.push(payload))
      .subscribe((s) => {
        if (s === "SUBSCRIBED" || s === "CHANNEL_ERROR" || s === "TIMED_OUT") {
          clearTimeout(t);
          resolve(s);
        }
      });
  });
  return { status, pings };
}

async function waitFor(fn, ms = 10000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
}

const clients = [];
try {
  // A family account can't listen.
  const fam = client();
  clients.push(fam);
  expect(!(await fam.auth.signInWithPassword({ email: "e2e-family@tfac-e2e.test", password: PW })).error, "family sign-in failed");
  const famJoin = await join(fam);
  expect(famJoin.status !== "SUBSCRIBED", "a family account joined admin:live");
  step(`family account refused at join (${famJoin.status})`);

  // An admin with a password but no two-factor yet can't listen.
  const adm = client();
  clients.push(adm);
  expect(!(await adm.auth.signInWithPassword({ email: "e2e-admin@tfac-e2e.test", password: PW })).error, "admin sign-in failed");
  const aal1 = await join(adm);
  expect(aal1.status !== "SUBSCRIBED", "an admin without two-factor joined admin:live");
  step(`admin without two-factor refused at join (${aal1.status})`);
  await adm.removeAllChannels();

  // Same admin after an authenticator code: joins and hears changes live.
  const { data: f, error: fe } = await adm.auth.mfa.enroll({ factorType: "totp", friendlyName: `live-${Date.now()}` });
  expect(!fe, `enroll failed: ${fe?.message}`);
  const { error: ve } = await adm.auth.mfa.challengeAndVerify({ factorId: f.id, code: await totp(f.totp.secret) });
  expect(!ve, `verify failed: ${ve?.message}`);
  const live = await join(adm);
  expect(live.status === "SUBSCRIBED", `two-factor admin could not join admin:live (${live.status})`);
  step("two-factor admin joined admin:live");

  const started = Date.now();
  await sql(`insert into public.contact_messages (topic, name, email, message) values ('question', 'Live Test', 'live-test@tfac-e2e.test', 'Is the admin console live?')`);
  const ping = await waitFor(() => live.pings.find((p) => p.table === "contact_messages"));
  expect(ping, "no ping for the new contact message within 10 seconds");
  expect(ping.op === "insert", `ping op was ${ping.op}`);
  const extra = Object.keys(ping).filter((k) => !["table", "op", "at", "id"].includes(k));
  expect(extra.length === 0, `ping carries more than the table name: ${extra.join(", ")}`);
  step(`contact form insert reached the admin in ${Date.now() - started} ms, with no row data`);

  await sql(`delete from public.contact_messages where email = 'live-test@tfac-e2e.test'`);
  expect(await waitFor(() => live.pings.find((p) => p.table === "contact_messages" && p.op === "delete")), "no ping for a delete");
  step("delete reached the admin too");

  console.log("ADMIN LIVE E2E PASSED");
} finally {
  for (const c of clients) await c.removeAllChannels();
}
process.exit(0);
