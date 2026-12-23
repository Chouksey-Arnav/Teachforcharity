import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/viewer";
import { createClient } from "@/lib/supabase/server";
import { FamilyWizard } from "./family-wizard";
import { TutorWizard } from "./tutor-wizard";
import { StudentFinish, StudentStart, StudentWaiting } from "./student-start";
import { formatDate } from "@/lib/time";
import type { Level } from "@/lib/constants";

export const metadata: Metadata = { title: "Get set up" };

export default async function OnboardingPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login?next=/onboarding");
  if (viewer.onboarded) {
    // Just finished (the last step's action re-renders this page): land on the dashboard's "You're all set up!".
    const justFinished = Date.now() - new Date(viewer.profile.onboarded_at ?? 0).getTime() < 15 * 60_000;
    redirect(justFinished ? "/dashboard?welcome=1" : "/dashboard");
  }

  const supabase = await createClient();
  const { data: subjects } = await supabase.from("subjects").select("id, slug, name, family, aliases, is_custom").eq("is_active", true).order("name");

  if (viewer.role === "family" && viewer.profile.account_kind === "student") {
    const [{ data: st }, { data: g }] = await Promise.all([
      supabase
        .from("students")
        .select("*, student_subjects(subject_id, level, years_playing, has_instrument, in_school_program, subjects(name, family))")
        .eq("family_id", viewer.id)
        .maybeSingle(),
      supabase.from("guardians").select("name, email, last_invited_at").eq("account_id", viewer.id).maybeSingle(),
    ]);
    const { data: signed } = st ? await supabase.from("consents").select("id").eq("student_id", st.id).is("revoked_at", null).maybeSingle() : { data: null };
    // Approved: the grade and instrument, then the dashboard. Not yet: wait for the parent.
    if (st && signed)
      return (
        <StudentFinish
          id={st.id}
          firstName={st.first_name}
          grade={st.grade}
          subjects={subjects ?? []}
          instruments={(st.student_subjects ?? []).map((ss) => ({
            subjectId: ss.subject_id,
            name: ss.subjects?.name ?? "Instrument",
            family: ss.subjects?.family ?? "other",
            level: ss.level as Level,
            yearsPlaying: ss.years_playing,
            hasInstrument: ss.has_instrument,
            inSchoolProgram: ss.in_school_program,
          }))}
        />
      );
    if (!st || !g || !viewer.profile.terms_version)
      return <StudentStart firstName={st?.first_name ?? viewer.profile.full_name} guardianName={g?.name ?? ""} guardianEmail={g?.email ?? ""} />;
    return <StudentWaiting key={g.email} guardian={g} deleteOn={formatDate(new Date(new Date(viewer.profile.created_at).getTime() + 14 * 86400000))} />;
  }

  if (viewer.role === "family") {
    const { data: students } = await supabase
      .from("students")
      .select("*, student_subjects(subject_id, level, years_playing, has_instrument, in_school_program, subjects(name, family))")
      .eq("family_id", viewer.id)
      .order("created_at")
      .limit(1);
    const s = students?.[0] ?? null;
    const p = viewer.profile;
    // Half-finished sign-ups pick up at the first thing still missing.
    const initialStep = !s ? 0 : !s.student_subjects?.length ? 1 : 2;
    return (
      <FamilyWizard
        invitedChild={await invitedChildName(supabase)}
        initialStep={initialStep}
        subjects={subjects ?? []}
        profile={{ fullName: p.full_name, phone: p.phone ?? "" }}
        student={
          s
            ? {
                id: s.id,
                firstName: s.first_name,
                grade: s.grade,
                county: s.county ?? "",
                school: s.school ?? "",
                about: s.notes ?? "",
                instruments: (s.student_subjects ?? []).map((ss) => ({
                  subjectId: ss.subject_id,
                  name: ss.subjects?.name ?? "Instrument",
                  family: ss.subjects?.family ?? "other",
                  level: ss.level as Level,
                  yearsPlaying: ss.years_playing,
                  hasInstrument: ss.has_instrument,
                  inSchoolProgram: ss.in_school_program,
                })),
              }
            : null
        }
      />
    );
  }

  if (viewer.role === "tutor" && viewer.tutor) {
    const { data: ts } = await supabase
      .from("tutor_subjects")
      .select("subject_id, own_level, years_playing, top_ensemble, teach_levels, subjects(name, family)")
      .eq("tutor_id", viewer.id);
    const t = viewer.tutor;
    const p = viewer.profile;
    const initialStep = !t.grade || !t.school ? 0 : !ts?.length ? 1 : 2;
    return (
      <TutorWizard
        initialStep={initialStep}
        subjects={subjects ?? []}
        profile={{
          fullName: p.full_name,
          grade: t.grade,
          school: t.school ?? "",
          county: t.county ?? "",
          bio: t.bio ?? "",
          guardianName: t.guardian_name ?? "",
          guardianEmail: t.guardian_email ?? "",
          guardianPhone: t.guardian_phone ?? "",
          instruments: (ts ?? []).map((x) => ({
            subjectId: x.subject_id,
            name: x.subjects?.name ?? "Instrument",
            family: x.subjects?.family ?? "other",
            ownLevel: x.own_level as "intermediate" | "advanced",
            yearsPlaying: x.years_playing,
            topEnsemble: x.top_ensemble,
            teachLevels: x.teach_levels as Level[],
          })),
        }}
        termsAccepted={Boolean(p.terms_version)}
      />
    );
  }

  redirect("/dashboard");
}

/** The child's first name saved from a parent invitation at sign-up, if any. */
async function invitedChildName(supabase: Awaited<ReturnType<typeof createClient>>): Promise<string | undefined> {
  const { data } = await supabase.auth.getUser();
  const v = data.user?.user_metadata?.invited_child;
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 40) : undefined;
}
