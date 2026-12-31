import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentHandOff } from "@/lib/auth/hand-off";
import { FinishSignIn } from "./finish";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Signing you in", robots: { index: false, follow: false } };

/** Only reached when Supabase turns our server away: the browser finishes the sign-in (src/lib/auth/hand-off.ts). */
export default async function SigningInPage() {
  const h = await currentHandOff();
  if (!h) redirect("/login");
  return <FinishSignIn tokenHash={h.tokenHash} type={h.type} startAgain={h.console || h.next.startsWith("/admin") ? "/admin/login" : "/login"} />;
}
