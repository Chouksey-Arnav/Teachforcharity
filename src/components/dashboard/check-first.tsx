import { cn } from "@/lib/cn";

/** The one place to go first: unread messages, or booking when nothing is booked (see checkFirst). */
export function CheckFirst({ className }: { className?: string }) {
  return <span className={cn("whitespace-nowrap rounded-full bg-pine-50 px-2 py-0.5 text-[11px] font-semibold leading-4 text-pine-800 ring-1 ring-pine-200", className)}>Check here first</span>;
}
