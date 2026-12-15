import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { getAdminSession } from "@/lib/admin/session";
import { safeNext } from "@/lib/redirect";
import { AdminSignIn } from "./form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin sign-in", robots: { index: false, follow: false } };

export default async function AdminLoginPage({ searchParams }: PageProps<"/admin/login">) {
  const sp = await searchParams;
  const raw = typeof sp.next === "string" ? safeNext(sp.next, "") : "";
  const next = raw === "/admin" || raw.startsWith("/admin/") || raw.startsWith("/admin?") ? raw : "";
  const session = await getAdminSession();
  if (session.state === "ok") redirect(next || "/admin");

  return (
    <main className="p-[clamp(8px,1.2vw,18px)]">
      <div className="lm-sky lm-sky-dusk lm-panel flex min-h-[calc(100dvh-2*clamp(8px,1.2vw,18px))] items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm animate-rise">
          <Logo className="mb-8" />
          <div className="lm-frost rounded-[26px] p-6 sm:p-7">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-ink text-glow">
              <LockKeyhole className="size-5" />
            </span>
            {session.state === "not_admin" && (
              <p className="mt-4 rounded-2xl bg-white/70 px-3.5 py-2.5 text-[13px] text-ink-2">
                You’re signed in as {session.email}, which isn’t an admin account. Entering the admin password switches to the admin account.
              </p>
            )}
            <AdminSignIn next={next} />
          </div>
        </div>
      </div>
    </main>
  );
}
