import type { Role } from "@/lib/viewer";

export type NavIcon =
  | "home" | "search" | "calendar" | "messages" | "students" | "profile" | "hours" | "report" | "review"
  | "overview" | "tutors" | "families" | "incidents" | "partners" | "settings" | "emails" | "verified" | "inbox" | "discover" | "practice" | "updates" | "book";

export interface NavItem {
  href: string;
  label: string;
  /** Mobile tab label (defaults to the first word of `label`). */
  short?: string;
  /** One line shown under the label in the mobile "More" sheet. */
  hint?: string;
  icon: NavIcon;
  badge?: number;
  /** The one place to go first right now (see checkFirst). */
  first?: boolean;
  /** Shown as one of the (at most four) bottom tabs on phones. Everything else lives under "More". */
  tab?: boolean;
  exact?: boolean;
  tone?: "danger";
}

export interface NavCounts {
  action: number;
  unread: number;
  updates?: number;
  /** Where "Check here first" goes. */
  first?: "messages" | "book" | null;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export interface Nav {
  groups: NavGroup[];
}

export const allItems = (nav: Nav) => nav.groups.flatMap((g) => g.items);

const HOME: NavItem = { href: "/dashboard", label: "Home", icon: "home", tab: true, exact: true, hint: "Your next steps at a glance" };
/** Straight to open times. The page picks the person when there is only one. */
const BOOK_ITEM: NavItem = { href: "/dashboard/book", label: "Book a session", short: "Book", icon: "book", tab: true, hint: "Pick a time in a couple of taps" };
const REPORT: NavItem = { href: "/dashboard/report", label: "Report a concern", icon: "report", tone: "danger", hint: "Goes straight to the program team" };

/**
 * Every page a role can reach, grouped the same way on desktop (sidebar) and
 * phones (bottom tabs + "More" sheet), so nothing is only reachable from a link
 * buried on another page.
 */
/**
 * `selfMatching` is app_settings.self_matching: off, families don't browse tutors. `tutorRequests` is
 * app_settings.tutor_requests: on, tutors get the "Get a student" page either way.
 */
export function navFor(role: Role, counts: NavCounts, kind?: string | null, selfMatching = false, tutorRequests = false): Nav {
  const nav = fullNav(role, counts, kind);
  if (selfMatching) return nav;
  return {
    ...nav,
    groups: nav.groups.map((g) => ({
      ...g,
      items: g.items
        .filter((i) => i.href !== "/dashboard/tutors" && (tutorRequests || i.href !== "/dashboard/find-students")),
    })),
  };
}

function fullNav(role: Role, counts: NavCounts, kind?: string | null): Nav {
  const BOOK: NavItem = { ...BOOK_ITEM, first: counts.first === "book" };
  const updates: NavItem = { href: "/dashboard/updates", label: "Updates", icon: "updates", badge: counts.updates, hint: "Everything new: messages, lessons, practice" };
  const lessons: NavItem = { href: "/dashboard/lessons", label: "Lessons", icon: "calendar", badge: counts.action, tab: true, hint: "Requests, booked lessons and confirmations" };
  const messages: NavItem = {
    href: "/dashboard/messages",
    label: "Messages",
    icon: "messages",
    badge: counts.unread,
    first: counts.first === "messages",
    tab: true,
    hint: role === "tutor" ? "Talk with your students and their families" : "Talk with your tutor",
  };

  if (role === "family" && kind === "student")
    return {
      groups: [
        {
          label: "Lessons",
          items: [
            HOME,
            BOOK,
            lessons,
            messages,
            { href: "/dashboard/practice", label: "Practice", icon: "practice", hint: "What your tutor wants you to practice" },
            updates,
            { href: "/dashboard/tutors", label: "Find tutors", short: "Tutors", icon: "search", hint: "Tutors matched to you" },
          ],
        },
        {
          label: "You",
          items: [
            { href: "/dashboard/students", label: "My music profile", icon: "profile", hint: "Instruments, level and free times" },
            { href: "/dashboard/profile", label: "Account", icon: "settings", hint: "Name, photo and settings" },
            REPORT,
          ],
        },
      ],
    };
  if (role === "family")
    return {
      groups: [
        {
          label: "Lessons",
          items: [
            HOME,
            BOOK,
            lessons,
            messages,
            { href: "/dashboard/practice", label: "Practice board", short: "Practice", icon: "practice", hint: "Homework and notes from tutors" },
            { href: "/dashboard/tutors", label: "Find tutors", short: "Tutors", icon: "search", hint: "Tutors matched to your student" },
            updates,
          ],
        },
        {
          label: "Family",
          items: [
            { href: "/dashboard/students", label: "Students & consent", icon: "students", hint: "Add students and approve lessons" },
            { href: "/dashboard/profile", label: "Account", icon: "profile", hint: "Name, photo and settings" },
            REPORT,
          ],
        },
      ],
    };
  if (role === "tutor")
    return {
      groups: [
        {
          label: "Teaching",
          items: [
            HOME,
            BOOK,
            lessons,
            messages,
            { href: "/dashboard/my-students", label: "My students", short: "Students", icon: "students", hint: "Practice, next lessons and messages per student" },
            updates,
            { href: "/dashboard/find-students", label: "Get a student", icon: "discover", hint: "Students who still need a tutor" },
          ],
        },
        {
          label: "You",
          items: [
            { href: "/dashboard/tutor-directory", label: "Fellow tutors", icon: "tutors", hint: "Who else teaches, and what" },
            { href: "/dashboard/hours", label: "Volunteer hours", icon: "hours", hint: "Verified hours and printable record" },
            { href: "/dashboard/profile", label: "Tutor profile", icon: "profile", hint: "Bio, instruments, availability" },
            REPORT,
          ],
        },
      ],
    };
  if (role === "reviewer")
    return {
      groups: [
        {
          label: "Review",
          items: [HOME, { href: "/dashboard/review", label: "Verify hours", short: "Verify", icon: "review", tab: true, hint: "This week’s confirmed lessons" }],
        },
        { label: "You", items: [{ href: "/dashboard/profile", label: "Account", icon: "profile", tab: true, hint: "Name and email settings" }] },
      ],
    };
  return { groups: [{ label: "Admin", items: [{ href: "/admin", label: "Admin console", icon: "overview", tab: true }] }] };
}
