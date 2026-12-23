"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export const REGISTER = [
  { href: "/signup?role=student", who: "student" },
  { href: "/signup?role=family", who: "parent" },
  { href: "/signup?role=tutor", who: "tutor" },
];

/** Three ways in, at the top of every public page for anyone signed out. Not on a parent's private
 * page or invitation: there, the only thing to do is approve. Phones get the short labels so it stays one row. */
export function RegisterBar() {
  if (/^\/(guardian|invite|confirm)\/./.test(usePathname())) return null;
  return (
    <nav aria-label="Register" className="border-b border-ink/10 bg-cream print:hidden">
      <div className="lm-wrap flex items-center justify-center gap-2 py-2.5 sm:gap-3">
        <span className="text-[13px] font-medium text-ink-2 sm:hidden" aria-hidden>
          Register as a
        </span>
        {REGISTER.map(({ href, who }) => (
          <Link key={href} href={href} className="lm-btn lm-btn-glass lm-btn-sm max-sm:!px-3.5" aria-label={`Register as a ${who}`}>
            <span className="hidden sm:inline">Register as a {who}</span>
            <span className="capitalize sm:hidden">{who}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
