import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SwitchAndOpen } from "@/components/account-switch";
import { getAdminSession } from "@/lib/admin/session";
import { canSwitchFrom } from "@/lib/admin/switch";
import { safeNext } from "@/lib/redirect";

export const metadata: Metadata = { title: "Switch to your tutor account", robots: { index: false, follow: false } };

/** A tutor link opened from inside the admin console lands here (src/lib/supabase/proxy.ts). */
export default async function SwitchPage({ searchParams }: PageProps<"/switch">) {
  const next = safeNext((await searchParams).next);
  const me = await getAdminSession();
  if (me.state !== "ok" || !me.userId) redirect("/dashboard");
  if (!(await canSwitchFrom(me.userId, "admin"))) redirect("/admin");
  return (
    <>
      <h1 className="display text-5xl">
        That’s in your <em>tutor</em> account
      </h1>
      <p className="mb-8 mt-3 text-muted">You’re in the admin console right now. Switch and we’ll open the page you wanted.</p>
      <SwitchAndOpen to="tutor" next={next}>
        Switch to Tutor and open it
      </SwitchAndOpen>
      <p className="mt-6 text-center text-sm">
        <Link href="/admin" className="font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink">
          Stay in Admin
        </Link>
      </p>
    </>
  );
}
