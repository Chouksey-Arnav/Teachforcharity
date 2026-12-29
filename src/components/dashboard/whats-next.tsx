import { cn } from "@/lib/cn";

/** A short numbered "here's what happens now", in the order it happens. */
export function WhatsNext({ items, title, className }: { items: string[]; title?: string; className?: string }) {
  return (
    <div className={className}>
      {title && <p className="text-[13px] font-semibold text-ink">{title}</p>}
      <ol className={cn("space-y-2.5", title && "mt-2.5")}>
        {items.map((t, i) => (
          <li key={t} className="flex gap-3 text-[14px] leading-snug text-ink-2">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-paper-2 text-[11px] font-semibold text-ink ring-1 ring-line" aria-hidden>
              {i + 1}
            </span>
            {t}
          </li>
        ))}
      </ol>
    </div>
  );
}
