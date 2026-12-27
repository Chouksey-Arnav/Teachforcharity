import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { getAdminSession } from "@/lib/admin/session";
import { canSwitchFrom, consoleStillUnlocked } from "@/lib/admin/switch";
import { SwitchAndOpen } from "@/components/account-switch";
import { makePageToken } from "@/lib/auth/form-guard";
import { safeNext } from "@/lib/redirect";
import { AdminDoor } from "./form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin sign-in", robots: { index: false, follow: false } };

export default async function AdminLoginPage({ searchParams }: PageProps<"/admin/login">) {
  const sp = await searchParams;
  const raw = typeof sp.next === "string" ? safeNext(sp.next, "") : "";
  const next = raw === "/admin" || raw.startsWith("/admin/") || raw.startsWith("/admin?") ? raw : "";
  const session = await getAdminSession();
  if (session.state === "ok") redirect(next || "/admin");

  // A tutor who already opened the console on this browser: one tap, no password.
  const oneTap = sp.password !== "1" && session.state === "not_admin" && !!session.userId && (await canSwitchFrom(session.userId, "tutor")) && (await consoleStillUnlocked());

  return (
    <main className="p-[clamp(8px,1.2vw,18px)]">
      <div className="lm-sky lm-sky-dusk lm-panel flex min-h-[calc(100dvh-2*clamp(8px,1.2vw,18px))] items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm animate-rise">
          <Logo className="mb-8" />
          <div className="lm-frost rounded-[26px] p-6 sm:p-7">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-ink text-glow">
              <LockKeyhole className="size-5" />
            </span>
            {oneTap && (
              <>
                <h1 className="lm-h3 mt-5">Admin console</h1>
                <p className="mb-6 mt-2 text-sm leading-relaxed text-muted">You’re in your tutor account right now.</p>
                <SwitchAndOpen to="admin" next={next || "/admin"}>
                  Switch to Admin
                </SwitchAndOpen>
              </>
            )}
            {!oneTap && session.state === "not_admin" && (
              <p className="mt-4 rounded-2xl bg-white/70 px-3.5 py-2.5 text-[13px] text-ink-2">
                You’re signed in as {session.email}, which isn’t an admin account. Continuing here switches to an admin account.
              </p>
            )}
            {!oneTap && <AdminDoor next={next} token={makePageToken()} />}
          </div>
        </div>
      </div>
    </main>
  );
}
