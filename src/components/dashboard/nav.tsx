"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  Bell,
  CalendarDays,
  CalendarPlus,
  ClipboardCheck,
  Clock3,
  Compass,
  ExternalLink,
  Flag,
  GraduationCap,
  HeartHandshake,
  Home,
  Inbox,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageCircle,
  Search,
  Settings,
  ShieldAlert,
  UserRound,
  Users,
  X,
  ListChecks,
} from "lucide-react";
import { allItems, type Nav, type NavIcon, type NavItem } from "./nav-config";
import { CheckFirst } from "./check-first";
import { LogoMark } from "@/components/brand/logo";
import { Avatar } from "@/components/ui/avatar";
import { Spinner } from "@/components/ui/button";
import { AccountSwitch, QuickSwitch } from "@/components/account-switch";
import { signOut } from "@/app/actions/auth";
import { cn } from "@/lib/cn";

const ICONS = {
  home: Home,
  search: Search,
  calendar: CalendarDays,
  messages: MessageCircle,
  students: Users,
  profile: UserRound,
  hours: Clock3,
  report: Flag,
  review: ClipboardCheck,
  overview: LayoutDashboard,
  tutors: GraduationCap,
  families: Users,
  incidents: ShieldAlert,
  partners: HeartHandshake,
  settings: Settings,
  emails: Mail,
  verified: BadgeCheck,
  inbox: Inbox,
  discover: Compass,
  practice: ListChecks,
  updates: Bell,
  book: CalendarPlus,
} as const satisfies Record<NavIcon, unknown>;

export interface Account {
  name: string;
  email: string;
  avatarPath: string | null;
  roleLabel: string;
}

function isActive(pathname: string, item: NavItem) {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/** Pages that aren't in the menu themselves but still deserve a name in the phone header. */
const EXTRA_TITLES: [string, string][] = [["/dashboard/my-students/", "Student"], ["/dashboard/tutors/", "Tutor"]];

/** Title of the page being viewed: the longest matching nav href wins (so /dashboard/tutors beats /dashboard). */
function useCurrentTitle(nav: Nav): string {
  const pathname = usePathname();
  const item = allItems(nav)
    .filter((i) => isActive(pathname, i))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return item?.label ?? EXTRA_TITLES.find(([p]) => pathname.startsWith(p))?.[1] ?? "Dashboard";
}

const badgeText = (n: number) => (n > 99 ? "99+" : String(n));

/** Swaps the icon for a spinner while the link's page is loading, so every tap gets instant feedback. */
function NavIconSlot({ icon, active, onInk, className }: { icon: NavIcon; active: boolean; onInk?: boolean; className?: string }) {
  const { pending } = useLinkStatus();
  const Icon = ICONS[icon];
  const tone = active ? (onInk ? "text-white" : "text-ink") : "text-muted group-hover:text-ink-2";
  if (pending) return <Spinner className={cn(onInk && active ? "text-white" : "text-ink", className)} />;
  return <Icon className={cn(tone, className)} strokeWidth={active ? 2.1 : 1.8} />;
}

const NavBadge = ({ n, className }: { n: number; className?: string }) => (
  <span className={cn("min-w-5 rounded-full bg-ink px-1.5 py-0.5 text-center text-[11px] font-semibold leading-none text-white", className)} aria-label={`${n} new`}>
    {badgeText(n)}
  </span>
);

export function SidebarNav({ nav }: { nav: Nav }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-1 flex-col gap-5" aria-label="Dashboard">
      {nav.groups.map((g) => (
        <div key={g.label}>
          <p className="app-nav-label">{g.label}</p>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((item) => {
              const active = isActive(pathname, item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn("app-nav-item group", item.tone === "danger" && !active && "text-clay-700 hover:text-clay-800")}
                  >
                    <NavIconSlot icon={item.icon} active={active} className="size-[17px]" />
                    <span className="flex-1">
                      {item.label}
                      {/* Under the label: beside it there's no room for a count as well. */}
                      {item.first && <CheckFirst className="mt-1 block w-fit" />}
                    </span>
                    {!!item.badge && <NavBadge n={item.badge} />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

const UPDATES = "/dashboard/updates";

/** The bell in the phone header: always one tap from anywhere, with how many things are new. */
function HeaderBell({ n, active }: { n: number; active: boolean }) {
  return (
    <Link
      href={UPDATES}
      aria-label={n ? `Updates, ${n} new` : "Updates"}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center rounded-full transition-[background-color,transform] duration-200 ease-[cubic-bezier(0.3,1.4,0.5,1)] active:scale-[0.94]",
        active ? "bg-ink text-glow" : "text-ink-2 hover:bg-paper-2",
      )}
    >
      <Bell className="size-[20px]" strokeWidth={active ? 2.1 : 1.8} />
      {n > 0 && (
        <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-ink px-1 text-center text-[10px] font-semibold leading-[18px] text-white ring-2 ring-cream">
          {badgeText(n)}
        </span>
      )}
    </Link>
  );
}

/**
 * Phone chrome: a slim header that names the current page (plus a one-tap
 * "Report" and a menu button), up to four bottom tabs, and a "More" sheet that
 * lists every page, the account, and sign-out.
 */
export function MobileChrome({ nav, account, alsoAdmin = false }: { nav: Nav; account: Account; alsoAdmin?: boolean }) {
  const pathname = usePathname();
  const title = useCurrentTitle(nav);
  const tabs = allItems(nav).filter((i) => i.tab).slice(0, 4);
  // Updates has its own bell in the header, so it doesn't also light up "More".
  const updates = allItems(nav).find((i) => i.href === UPDATES);
  const moreBadge = allItems(nav).some((i) => !i.tab && i.badge && i.href !== UPDATES);
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  // Close the sheet whenever navigation lands on a new page.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const moreActive = !tabs.some((t) => isActive(pathname, t)) && pathname !== "/dashboard";

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink/[0.08] bg-cream/80 px-4 backdrop-blur-md lg:hidden">
        <Link href="/dashboard" aria-label="Dashboard home" className="shrink-0">
          <LogoMark className="size-7" />
        </Link>
        <p className="min-w-0 flex-1 truncate text-[16px] font-semibold tracking-[-0.012em]">{title}</p>
        {alsoAdmin && <QuickSwitch to="admin" />}
        {updates && <HeaderBell n={updates.badge ?? 0} active={isActive(pathname, updates)} />}
        {!pathname.startsWith("/dashboard/report") && allItems(nav).some((i) => i.href === "/dashboard/report") && (
          <Link
            href="/dashboard/report"
            aria-label="Report a concern"
            className={cn("flex shrink-0 items-center justify-center gap-1 rounded-full border border-clay-500/25 bg-white/60 text-xs font-semibold text-clay-700 hover:bg-clay-50", alsoAdmin ? "size-9" : "px-3 py-1.5")}
          >
            {/* The account switch needs the room, so the flag stands alone beside it. */}
            <Flag className="size-3.5" /> {!alsoAdmin && "Report"}
          </Link>
        )}
        <button type="button" onClick={() => setOpen(true)} className="-mr-1 shrink-0 rounded-full p-1 hover:bg-paper-2" aria-haspopup="dialog">
          <span className="sr-only">Open menu</span>
          <Avatar name={account.name} path={account.avatarPath} size={30} />
        </button>
      </header>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-ink/[0.08] bg-cream/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="Dashboard tabs">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
          {tabs.map((item) => {
            const active = isActive(pathname, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn("group relative flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px]", active ? "font-semibold text-ink" : "font-medium text-muted")}
              >
                <span className={cn("flex h-7 w-14 items-center justify-center rounded-full transition-colors", active && "bg-ink/[0.08]")}>
                  <NavIconSlot icon={item.icon} active={active} className="size-[19px]" />
                </span>
                {item.short ?? item.label.split(" ")[0]}
                {/* No room for the words on a tab: a dot, unless there's a number already. The words are on Home and in the menu. */}
                {item.first && !item.badge && (
                  <span className="absolute left-[calc(50%+10px)] top-2 size-2 rounded-full bg-pine-600 ring-2 ring-cream">
                    <span className="sr-only">Check here first</span>
                  </span>
                )}
                {!!item.badge && (
                  <span className="absolute left-[calc(50%+8px)] top-1 min-w-4 rounded-full bg-ink px-1 text-center text-[10px] font-semibold leading-4 text-white ring-2 ring-cream">
                    {badgeText(item.badge)}
                  </span>
                )}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            className={cn("relative flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px]", moreActive ? "font-semibold text-ink" : "font-medium text-muted")}
          >
            <span className={cn("flex h-7 w-14 items-center justify-center rounded-full transition-colors", moreActive && "bg-ink/[0.08] text-ink")}>
              <Menu className="size-[19px]" strokeWidth={moreActive ? 2.1 : 1.8} />
            </span>
            More
            {moreBadge && <span className="absolute left-[calc(50%+10px)] top-2 size-2 rounded-full bg-ink ring-2 ring-cream" />}
          </button>
        </div>
      </nav>

      <dialog
        ref={dialog}
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        aria-label="Menu"
        className="m-0 mt-auto max-h-[88dvh] w-full max-w-none animate-rise overflow-y-auto rounded-t-[28px] bg-cream p-0 text-ink shadow-pop backdrop:bg-ink/40 backdrop:backdrop-blur-[3px] lg:hidden"
      >
        <div className="px-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-3">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-ink/15" aria-hidden />
          <div className="lm-frost flex items-center gap-3 rounded-2xl p-3">
            <Avatar name={account.name} path={account.avatarPath} size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{account.name}</p>
              <p className="truncate text-xs text-muted">
                {account.roleLabel} · {account.email}
              </p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded-full p-2 text-muted hover:bg-paper-2" aria-label="Close menu">
              <X className="size-5" />
            </button>
          </div>

          {alsoAdmin && <AccountSwitch here="tutor" className="mt-3" />}

          {nav.groups.map((g) => (
            <div key={g.label} className="mt-5">
              <p className="app-nav-label px-1">{g.label}</p>
              <ul className="overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card">
                {g.items.map((item) => {
                  const active = isActive(pathname, item);
                  return (
                    <li key={item.href} className="border-b border-ink/[0.07] last:border-0">
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        onClick={() => active && setOpen(false)}
                        className={cn("group flex items-center gap-3 px-4 py-3", active ? "bg-paper-2" : "active:bg-paper-2")}
                      >
                        <span className={cn("flex size-9 items-center justify-center rounded-xl", item.tone === "danger" ? "bg-clay-50" : active ? "bg-white" : "bg-paper-2")}>
                          <NavIconSlot icon={item.icon} active={active} className={cn("size-[18px]", item.tone === "danger" && "text-clay-700")} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn("block text-[15px]", active ? "font-semibold" : "font-medium", item.tone === "danger" && "text-clay-800")}>{item.label}</span>
                          {item.hint && <span className="block truncate text-xs text-muted">{item.hint}</span>}
                        </span>
                        {item.first && <CheckFirst />}
                        {!!item.badge && (
                          <NavBadge n={item.badge} />
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <div className="mt-5 grid grid-cols-2 gap-2">
            <Link href="/" className="lm-btn lm-btn-glass lm-btn-sm w-full">
              <ExternalLink className="size-4" /> Public website
            </Link>
            <form action={signOut}>
              <button className="lm-btn lm-btn-ink lm-btn-sm w-full">
                <LogOut className="size-4" /> Sign out
              </button>
            </form>
          </div>
        </div>
      </dialog>
    </>
  );
}
