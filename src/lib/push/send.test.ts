import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendNotification = vi.fn();
vi.mock("web-push", () => ({ default: { sendNotification: (...a: unknown[]) => sendNotification(...a) } }));
const { pushForEmail } = await import("./send");

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };

/**
 * Just enough of the Supabase client for send.ts, with production's access
 * rules: the server key may not read `profiles` (that failed silently for
 * months), so anything but the lookup function and push_subscriptions errors.
 */
function fakeDb(subs: Sub[], { lookupError = false } = {}) {
  const deleted: string[] = [];
  const updated: string[] = [];
  const denied = { data: null, error: { message: "permission denied" } };
  const db = {
    rpc: async (fn: string) => (fn !== "push_devices_for_email" || lookupError ? denied : { data: subs, error: null }),
    from(table: string) {
      if (table !== "push_subscriptions") throw new Error(`production denies the server key on ${table}`);
      return {
        delete: () => ({ eq: async (_c: string, id: string) => (deleted.push(id), { error: null }) }),
        update: () => ({ eq: async (_c: string, id: string) => (updated.push(id), { error: null }) }),
      };
    },
  };
  return { db: db as never, deleted, updated };
}

const sub = (id: string): Sub => ({ id, endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: "k", auth: "a" });

beforeEach(() => {
  sendNotification.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "pub");
  vi.stubEnv("VAPID_PRIVATE_KEY", "priv");
  vi.stubEnv("VAPID_SUBJECT", "mailto:team@example.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("pushForEmail", () => {
  it("sends to every device, and forgets devices the push service says are gone", async () => {
    sendNotification.mockImplementation(async (s: { endpoint: string }) => {
      if (s.endpoint.endsWith("/gone")) throw Object.assign(new Error("Gone"), { statusCode: 410 });
      if (s.endpoint.endsWith("/flaky")) throw Object.assign(new Error("Server error"), { statusCode: 500 });
    });
    const { db, deleted, updated } = fakeDb([sub("ok"), sub("gone"), sub("flaky")]);
    const n = await pushForEmail(db, "Mom@Example.test", "new_message", { sender_name: "Maya R.", thread_id: "x" });
    expect(n).toBe(1);
    expect(deleted).toEqual(["gone"]);
    expect(updated).toEqual(["ok"]);
    const body = JSON.parse(sendNotification.mock.calls[0][1]);
    expect(body.title).toBe("New message from Maya R.");
    expect(sendNotification.mock.calls[0][2]).toMatchObject({ urgency: "high", vapidDetails: { publicKey: "pub", privateKey: "priv" } });
  });

  it("does nothing without keys, for other templates, or for people without a device", async () => {
    const { db } = fakeDb([sub("ok")]);
    expect(await pushForEmail(db, "a@b.test", "weekly_digest", {})).toBe(0);
    expect(await pushForEmail(fakeDb([]).db, "guardian@b.test", "new_message", {})).toBe(0);
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(await pushForEmail(db, "a@b.test", "new_message", {})).toBe(0);
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("never throws into the email worker, and a refused lookup is logged instead of swallowed", async () => {
    const down = { rpc: () => { throw new Error("db down"); } } as never;
    await expect(pushForEmail(down, "a@b.test", "new_message", {})).resolves.toBe(0);
    await expect(pushForEmail(fakeDb([sub("ok")], { lookupError: true }).db, "a@b.test", "new_message", {})).resolves.toBe(0);
    expect(console.error).toHaveBeenLastCalledWith("[push] lookup failed:", "permission denied");
  });
});
