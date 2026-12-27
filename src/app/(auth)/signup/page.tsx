import type { Metadata } from "next";
import { pageSeo } from "@/lib/seo/meta";
import Link from "next/link";
import { useAnotherEmail } from "@/app/actions/auth";
import { Notice } from "@/components/ui/notice";
import { makePageToken } from "@/lib/auth/form-guard";
import { verifiedEmail } from "@/lib/auth/verified-email";
import { RoleDoors, SignupForm, type Role } from "./form";

export const metadata: Metadata = pageSeo(
  "/signup",
  "Create an account",
  "Register for free band and orchestra lessons as a student or a parent, or sign up to teach as a high school musician.", { ownImage: true });

const COPY: Record<Role, { title: React.ReactNode; lead: string }> = {
  student: { title: <>Register as a <em>student</em></>, lead: "Free lessons for grades 6–8. This takes about a minute." },
  family: { title: <>Register as a <em>parent</em></>, lead: "Free lessons for your middle schooler. About two minutes, start to finish." },
  tutor: { title: <>Register as a <em>tutor</em></>, lead: "Teach what you play and earn verified hours. About two minutes, plus one tap from your parent." },
};

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const sp = await searchParams;
  const role = sp.role === "tutor" || sp.role === "family" || sp.role === "student" ? sp.role : sp.role === "parent" ? "family" : null;
  // From a parent invitation email: pre-fill the parent's email and remember which child asked.
  const invitedEmail = typeof sp.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(sp.email) ? sp.email.slice(0, 200) : undefined;
  const invitedChild = typeof sp.child === "string" && /^[^0-9@/:<>]{1,40}$/.test(sp.child.trim()) ? sp.child.trim() : undefined;
  // They typed a code on the sign-in page but had no account: the email is already confirmed.
  const confirmed = await verifiedEmail();
  const confirmedEmail = confirmed && (!invitedEmail || invitedEmail.toLowerCase() === confirmed) ? confirmed : undefined;
  return (
    <>
      <h1 className="display text-5xl">{role ? COPY[role].title : <>Who’s <em>registering?</em></>}</h1>
      <p className="mt-3 text-muted">{role ? COPY[role].lead : "Everything here is free. Pick one to start."}</p>
      {confirmedEmail && (
        <Notice tone="success" className="mt-6 animate-rise" title="Your email is confirmed">
          <p>
            <strong className="break-all font-semibold text-ink">{confirmedEmail}</strong> doesn’t have an account yet. {role ? "Fill this in and you’re in: no more codes." : "Tell us who you are to create one."}
          </p>
          <form action={useAnotherEmail}>
            <button className="mt-1 py-1 font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink">Use a different email</button>
          </form>
        </Notice>
      )}
      {role ? <SignupForm key={role} role={role} invitedEmail={invitedEmail} invitedChild={invitedChild} confirmedEmail={confirmedEmail} token={makePageToken()} /> : <RoleDoors />}
      <div className="mt-8 space-y-2 text-center text-sm text-muted">
        {role && (
          <p>
            Not a {role === "family" ? "parent" : role}?{" "}
            <Link href="/signup" className="font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink">
              Choose again
            </Link>
          </p>
        )}
        <p>
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink">
            Sign in
          </Link>
        </p>
      </div>
    </>
  );
}
