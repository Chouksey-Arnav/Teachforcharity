"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";

/** On every page but Home: the setup step that's still blocking lessons, one tap away. */
export function SetupBar({ title }: { title: string }) {
  const path = usePathname();
  // Home shows the step itself, and the pages that finish it don't need a sign pointing back.
  if (path === "/dashboard" || path === "/dashboard/profile" || path.startsWith("/dashboard/students")) return null;
  return (
    <Link href="/dashboard#next-step" className="mb-6 flex animate-rise items-center gap-3 rounded-2xl border border-ink/15 bg-card px-4 py-3 text-[14px] shadow-card transition hover:shadow-lift print:hidden">
      <span className="min-w-0 flex-1">
        <span className="font-semibold text-pine-800">Do this next: </span>
        <span className="font-semibold text-ink">{title}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-ink" aria-hidden />
    </Link>
  );
}
