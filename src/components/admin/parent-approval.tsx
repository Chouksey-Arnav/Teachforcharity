import Link from "next/link";
import { ago } from "@/components/admin/ui";
import { RemindParentButton } from "@/components/admin/match-desk";
import { Badge } from "@/components/ui/badge";
import { parentStep, type BoardTutor } from "@/lib/admin/match-board";

/** A tutor's parent, in one cell: approved, a button to remind them, or what's missing. The same on every admin page. */
export function ParentApproval({ tutor }: { tutor: Pick<BoardTutor, "id" | "status" | "parent_approved" | "parent_email" | "parent_asked_at"> }) {
  const step = parentStep(tutor);
  if (step === "approved") return <Badge tone="pine">Approved</Badge>;
  if (step === "stopped") return <Badge tone="clay">Not approved</Badge>;
  if (step === "no_email")
    return (
      <span className="text-xs text-muted">
        No parent email yet ·{" "}
        <Link href={`/admin/communications?to=tutor:${tutor.id}`} className="whitespace-nowrap text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
          Ask tutor
        </Link>
      </span>
    );
  return (
    <span className="inline-flex flex-col gap-1">
      <RemindParentButton tutorId={tutor.id} />
      <span className="text-xs text-muted">{tutor.parent_asked_at ? `Emailed ${ago(tutor.parent_asked_at)}` : "Not emailed yet"}</span>
    </span>
  );
}
