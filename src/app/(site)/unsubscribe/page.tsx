import type { Metadata } from "next";
import { UnsubscribeButton } from "./client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * Opened from the link at the bottom of an email to a form sign-up. Viewing
 * the page changes nothing (email scanners open links); a button press does.
 */
export default async function UnsubscribePage({ searchParams }: PageProps<"/unsubscribe">) {
  const sp = await searchParams;
  const t = typeof sp.t === "string" ? sp.t : "";
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t);
  return (
    <div className="lm-wash">
      <div className="mx-auto max-w-xl px-4 py-16 sm:px-6 sm:py-24">
        <p className="eyebrow">Email settings</p>
        {valid ? (
          <>
            <h1 className="display mt-3 text-4xl">
              Stop these <em>emails</em>?
            </h1>
            <p className="mt-3 text-muted">You signed up through a Teach for a Cause form. Unsubscribe and we won’t email you about it again.</p>
            <UnsubscribeButton token={t} />
          </>
        ) : (
          <>
            <h1 className="display mt-3 text-4xl">This link doesn’t work</h1>
            <p className="mt-3 text-muted">Use the unsubscribe link at the bottom of the email, or reply to it and ask us to stop.</p>
          </>
        )}
      </div>
    </div>
  );
}
