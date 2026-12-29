import { FAQ_GROUPS } from "@/content/faq";
import { PUBLIC_PAGES } from "@/lib/seo/pages";
import { SITE } from "@/lib/site";

const link = (path: string) => (path === "/" ? SITE.url : `${SITE.url}${path}`);

const FACTS = [
  "Lessons are free for families, always. There is no fee and no payment information anywhere on the site.",
  "Tutors are high school students (grades 9–12) who play band or orchestra instruments. They are volunteers, not certified teachers.",
  "Students are middle schoolers (grades 6–8) in North Carolina. A student can register, or a parent can register them; either way a parent or guardian must approve before any lesson, message or tutor profile unlocks. Families who aren't eligible yet, or whose instrument has no tutor yet, can join a waitlist without an account.",
  "Lessons are 30, 45 or 60 minutes, one at a time or weekly, between 8 AM and 10 PM Eastern. Up to 3 lessons can be booked ahead with one tutor at once. No Google account is needed to join a lesson.",
  "After a lesson, tutors leave practice tasks on the student's Practice board, usually due before the next lesson. Daily tasks are ticked once a day, and the tutor sees each day the student practised.",
  "Lessons are one-on-one over Google Meet, never recorded, with a parent home or nearby.",
  "Messages inside the site are filtered and scanned; phone numbers, emails, links and social media are blocked, and parents can read every message.",
  "Tutors earn volunteer hours that are logged by the tutor and confirmed by the family. They count once both agree, and the program and its partner nonprofit can review any lesson.",
  "Donating to the partner nonprofit's cause, when one is posted, is optional and happens on the nonprofit's own site.",
  "Families can reach the program team, or report a concern, from the contact page without an account.",
];

/** /llms.txt: a short, curated map for language-model crawlers (https://llmstxt.org). */
export function llmsTxt(): string {
  return [
    `# ${SITE.name}`,
    "",
    `> ${SITE.description}`,
    "",
    "## Key facts",
    ...FACTS.map((f) => `- ${f}`),
    "",
    "## Pages",
    ...PUBLIC_PAGES.map((p) => `- [${p.title}](${link(p.path)}): ${p.summary}`),
    "",
    "## Optional",
    `- [Full text for AI assistants](${SITE.url}/llms-full.txt): the key facts and every frequently asked question, in one file.`,
    `- [Sitemap](${SITE.url}/sitemap.xml)`,
    "",
  ].join("\n");
}

/** /llms-full.txt: the same facts plus every FAQ answer, so an assistant can answer without crawling the site. */
export function llmsFullTxt(): string {
  return [
    `# ${SITE.name}`,
    "",
    `> ${SITE.description}`,
    "",
    `Website: ${SITE.url}`,
    `Region served: ${SITE.region}`,
    "",
    "## Key facts",
    ...FACTS.map((f) => `- ${f}`),
    "",
    "## Frequently asked questions",
    "",
    ...FAQ_GROUPS.flatMap((g) => [`### ${g.title}`, "", ...g.items.flatMap((i) => [`#### ${i.q}`, "", i.a, ""])]),
    "## Pages",
    ...PUBLIC_PAGES.map((p) => `- [${p.title}](${link(p.path)}): ${p.summary}`),
    "",
  ].join("\n");
}

export function textResponse(body: string): Response {
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600, s-maxage=86400" },
  });
}
