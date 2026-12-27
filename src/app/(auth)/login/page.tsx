import type { Metadata } from "next";
import Link from "next/link";
import { makePageToken } from "@/lib/auth/form-guard";
import { LoginForm } from "./form";
import { Notice } from "@/components/ui/notice";

export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: true } };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "";
  const addingTutor = sp.add === "tutor";
  return (
    <>
      <h1 className="display text-5xl">{addingTutor ? "Add your tutor account" : "Welcome back"}</h1>
      <p className="mt-3 text-muted">
        {addingTutor
          ? "Sign in to it once on this browser. After that, one tap switches between Tutor and Admin."
          : "Students, parents and tutors all sign in here. We’ll email you a code. New? The same code gets you started."}
      </p>
      {sp.error === "link" && (
        <Notice tone="warning" className="mt-6" title="That link didn’t work">
          It may have expired or already been used. Sign in below and we’ll email you a code.
        </Notice>
      )}
      {sp.created === "1" && (
        <Notice tone="success" className="mt-6" title="Your account is ready">
          Your email is verified. Sign in below and we’ll email you one more code.
        </Notice>
      )}
      {sp.signedout === "everywhere" && (
        <Notice tone="success" className="mt-6" title="Signed out everywhere">
          Every device that was signed in to your account has been signed out.
        </Notice>
      )}
      {sp.password === "updated" && (
        <Notice tone="success" className="mt-6" title="Password updated">
          Sign in with your new password.
        </Notice>
      )}
      <LoginForm next={next} addingTutor={addingTutor} token={makePageToken()} />
      <p className="mt-8 text-center text-sm text-muted">
        New here?{" "}
        <Link href="/signup" className="font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink">
          Register
        </Link>
      </p>
    </>
  );
}
