import { attendanceEvidence } from "@/lib/attendance";
import { Badge } from "@/components/ui/badge";

/** For whoever certifies hours: did both sides open this lesson from the site? */
export function AttendanceBadge({ s }: { s: Parameters<typeof attendanceEvidence>[0] }) {
  const { label, solid } = attendanceEvidence(s);
  return label ? <Badge tone={solid ? "pine" : "brass"}>{label}</Badge> : null;
}
