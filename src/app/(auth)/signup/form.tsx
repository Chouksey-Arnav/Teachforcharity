"use client";
import Link from "next/link";
import { useActionState, useEffect, useState, useTransition } from "react";
import { ArrowLeft, Check, Copy, GraduationCap, Link2, Music2, Share2, Users } from "lucide-react";
import { signUp, verifySignup } from "@/app/actions/auth";
import { createParentInviteLink } from "@/app/actions/public";
import { Button } from "@/components/ui/button";
import { ParentJourney } from "@/components/forms/parent-journey";
import { HiddenBox, useFormGuard } from "@/components/auth/form-guard";
import { CodeStep } from "@/components/auth/code-step";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Submit } from "@/components/ui/submit";
import { Notice } from "@/components/ui/notice";
import { LegalLink } from "@/components/forms/consent-form";
import { SITE } from "@/lib/site";

export type Role = "student" | "family" | "tutor";

const ROLES = [
  { key: "student", icon: Music2, title: "Register as a student", body: "Grades 6–8. I want free lessons." },
  { key: "family", icon: Users, title: "Register as a parent", body: "I’m signing up my middle schooler." },
  { key: "tutor", icon: GraduationCap, title: "Register as a tutor", body: "Grades 9–12. I want to teach." },
] as const;

/** The first question when someone arrives without choosing: three doors, one tap. */
export function RoleDoors() {
  return (
    <nav aria-label="Choose how to register" className="mt-8 grid gap-3">
      {ROLES.map(({ key, icon: Icon, title, body }) => (
        <Link
          key={key}
          href={`/signup?role=${key}`}
          className="group flex items-center gap-4 rounded-2xl border border-line bg-card p-5 shadow-card transition hover:-translate-y-px hover:border-line-2 hover:shadow-lift"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-[13px] bg-ink text-glow">
            <Icon className="size-5" strokeWidth={1.8} aria-hidden />
          </span>
          <span>
            <span className="block font-semibold text-ink">{title}</span>
            <span className="mt-0.5 block text-[14px] text-muted">{body}</span>
          </span>
        </Link>
      ))}
    </nav>
  );
}

const FIELDS = ["role", "fullName", "email", "agree", "guardianName", "guardianEmail", "invitedChild"] as const;

export function SignupForm({ role, invitedEmail, invitedChild, confirmedEmail, token }: { role: Role; token: string; invitedEmail?: string; invitedChild?: string; confirmedEmail?: string }) {
  const { guarded, withToken } = useFormGuard(token);
  // A confirmed email gets no code, so there is nothing to guard.
  const [state, action] = useActionState(confirmedEmail ? signUp : guarded(signUp), null);
  const [verifyState, verifyAction] = useActionState(verifySignup, null);
  // What was submitted in step 1, carried into step 2 (the account is created only after the code checks out).
  const [details, setDetails] = useState<Record<string, string>>({});
  const [step, setStep] = useState<"details" | "code" | "link">("details");

  useEffect(() => {
    if (state?.ok) setStep("code");
  }, [state]);

  if (step === "link") return <TextMyParent name={details.fullName ?? ""} onBack={() => setStep("details")} />;

  if (step === "code") {
    return (
      <form action={verifyAction} className="mt-8" noValidate>
        {role === "family" && <ParentJourney screen={1} className="mb-8" />}
        {Object.entries(details).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <h2 className="display mb-4 text-3xl">Check your email</h2>
        <CodeStep
          email={details.email}
          purpose="signup"
          name={details.fullName}
          withToken={withToken}
          error={verifyState && !verifyState.ok ? verifyState.error.message : null}
          onBack={() => setStep("details")}
        >
          <Submit className="w-full" size="lg" pendingText="Verifying…">
            Verify and create account
          </Submit>
        </CodeStep>
      </form>
    );
  }

  const fe = state && !state.ok ? state.fieldErrors ?? {} : {};
  const student = role === "student";

  return (
    <form
      action={(fd: FormData) => {
        setDetails(Object.fromEntries(FIELDS.flatMap((k) => (fd.get(k) ? [[k, k.toLowerCase().includes("email") ? String(fd.get(k)).trim().toLowerCase() : String(fd.get(k))]] : []))));
        action(fd);
      }}
      className="mt-8 space-y-5"
      noValidate
    >
      <input type="hidden" name="role" value={role} />
      <HiddenBox />
      {role === "family" && <ParentJourney screen={0} />}
      {role === "family" && invitedChild && (
        <>
          <input type="hidden" name="invitedChild" value={invitedChild} />
          <Notice tone="info" title={`${invitedChild} asked you to sign them up`}>
            Create your parent account, add {invitedChild}, and approve. It takes about two minutes.
          </Notice>
        </>
      )}
      <Field
        label={student ? "Your first name" : role === "family" ? "Your full name (parent or guardian)" : "Your full name"}
        htmlFor="fullName"
        hint={role === "tutor" ? "It goes on your hours record. Families only see your first name and last initial." : undefined}
        error={fe.fullName}
      >
        <Input
          id="fullName"
          name="fullName"
          defaultValue={details.fullName}
          autoComplete={student ? "given-name" : "name"}
          maxLength={student ? 40 : 120}
          required
          aria-invalid={Boolean(fe.fullName)}
        />
      </Field>
      {confirmedEmail ? (
        <input type="hidden" name="email" value={confirmedEmail} />
      ) : (
        <Field label="Your email" htmlFor="email" error={fe.email} hint="We’ll send a 6-digit code. No password needed.">
          <Input
            id="email"
            name="email"
            type="email"
            defaultValue={details.email ?? (role === "family" ? invitedEmail : undefined)}
            autoComplete="email"
            required
            aria-invalid={Boolean(fe.email)}
          />
        </Field>
      )}

      {student && (
        <fieldset className="space-y-5 rounded-2xl border border-line bg-white/60 p-4 sm:p-5">
          <legend className="sr-only">Your parent or guardian</legend>
          <p className="text-[14px] leading-relaxed text-ink-2">
            <strong className="font-semibold text-ink">Your parent says yes with one tap.</strong> We’ll email them a button. Your lessons unlock as soon as they
            press it.
          </p>
          <Field label="Your parent or guardian’s name" htmlFor="guardianName" error={fe.guardianName}>
            <Input
              id="guardianName"
              name="guardianName"
              defaultValue={details.guardianName}
              autoComplete="off"
              maxLength={120}
              placeholder="First and last name"
              required
              aria-invalid={Boolean(fe.guardianName)}
            />
          </Field>
          <div>
            <Field label="Their email" htmlFor="guardianEmail" error={fe.guardianEmail}>
              <Input
                id="guardianEmail"
                name="guardianEmail"
                type="email"
                defaultValue={details.guardianEmail}
                autoComplete="off"
                required
                aria-invalid={Boolean(fe.guardianEmail)}
              />
            </Field>
            <button
              type="button"
              onClick={(e) => {
                const typed = new FormData(e.currentTarget.form!).get("fullName");
                setDetails((d) => ({ ...d, fullName: String(typed ?? "") }));
                setStep("link");
              }}
              className="mt-1 py-1.5 text-[13.5px] font-semibold text-ink underline decoration-ink/25 underline-offset-4 transition-colors hover:decoration-ink"
            >
              Don’t know their email? Get a link to text them
            </button>
          </div>
        </fieldset>
      )}

      <div>
        <Checkbox
          name="agree"
          defaultChecked={details.agree === "on"}
          key={details.agree ?? "off"}
          required
          aria-invalid={Boolean(fe.agree)}
          label={
            <>
              {student
                ? `I agree to the `
                : role === "family"
                  ? "I’m 18 or older, I’m the student’s parent or legal guardian, and I agree to the "
                  : "I’m in high school (grades 9–12), and I agree to the "}
              <LegalLink href="/legal/terms">Terms</LegalLink> and <LegalLink href="/legal/privacy">Privacy Policy</LegalLink>
              {student ? `, and I authorize ${SITE.name} to ask my parent or guardian to approve my account.` : "."}
            </>
          }
        />
        {fe.agree && <p className="mt-1.5 pl-7 text-[13px] text-clay-700">{fe.agree}</p>}
      </div>
      {state && !state.ok && !Object.keys(fe).length && <Notice tone="danger">{state.error.message}</Notice>}
      <Submit className="w-full" size="lg" pendingText={confirmedEmail ? "Creating your account…" : "Sending code…"}>
        {confirmedEmail ? "Create my account" : "Continue"}
      </Submit>
      {role !== "tutor" && (
        <p className="text-center text-[13px] leading-relaxed text-muted">
          For North Carolina middle schoolers in grades 6–8. Not there yet?{" "}
          <Link href="/waitlist" className="font-semibold text-ink underline underline-offset-4">
            Join the waitlist
          </Link>
          .
        </p>
      )}
    </form>
  );
}

/**
 * For a student who doesn't know a parent's email: a link to text instead. The parent opens it, makes the account
 * and approves. No account is created here; we keep only the first name, and delete it after 14 days.
 */
function TextMyParent({ name: initialName, onBack }: { name: string; onBack: () => void }) {
  const [name, setName] = useState(initialName);
  const [link, setLink] = useState<{ url: string } | { error: string } | null>(null);
  const [linking, startLink] = useTransition();
  if (link && "url" in link) return <InviteLink url={link.url} name={name} onBack={() => setLink(null)} />;
  return (
    <form
      noValidate
      className="mt-8 animate-rise space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        startLink(async () => {
          const r = await createParentInviteLink({ childFirst: name, note: "" });
          setLink(r?.ok && r.data ? { url: r.data.url } : { error: r && !r.ok ? r.fieldErrors?.childFirst ?? r.error.message : "Something went wrong." });
        });
      }}
    >
      <Notice tone="info" title="Your parent signs you up instead">
        Text them a link. It explains the lessons, and they can make the account and approve you in about two minutes.
      </Notice>
      <Field label="Your first name" htmlFor="childFirst" error={link && "error" in link ? link.error : undefined}>
        <Input id="childFirst" autoComplete="given-name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Button type="submit" size="lg" className="w-full" pending={linking}>
        <Link2 className="size-4" /> Get my link
      </Button>
      <button type="button" onClick={onBack} className="block w-full text-center text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
        ← I know their email
      </button>
    </form>
  );
}

/** The link a student texts their parent. Opens the invitation page for 14 days. */
function InviteLink({ url, name, onBack }: { url: string; name: string; onBack: () => void }) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function"), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="mt-8 animate-rise space-y-4">
      <div className="rounded-2xl border border-pine-200 bg-pine-50 p-5" role="status">
        <p className="display text-2xl">Here’s your link!</p>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">
          Text it to your parent or guardian. It opens a page that explains the program and lets them approve {name.trim() || "you"}. It works for 14 days.
          Only send it to your parent.
        </p>
      </div>
      <label htmlFor="invite-link" className="sr-only">
        Your invitation link
      </label>
      <Input id="invite-link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="font-mono text-[13px]" />
      <div className="grid gap-2 sm:grid-cols-2">
        <Button type="button" size="lg" className="w-full" onClick={copy}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied!" : "Copy link"}
        </Button>
        {canShare ? (
          <Button type="button" variant="secondary" size="lg" className="w-full" onClick={() => navigator.share({ title: "Free music lessons", text: `Can you approve my free music lessons?`, url }).catch(() => {})}>
            <Share2 className="size-4" /> Share
          </Button>
        ) : (
          <Button type="button" variant="secondary" size="lg" className="w-full" onClick={onBack}>
            <ArrowLeft className="size-4" /> Back
          </Button>
        )}
      </div>
      {canShare && (
        <button type="button" onClick={onBack} className="block w-full text-center text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
          ← Back
        </button>
      )}
    </div>
  );
}
