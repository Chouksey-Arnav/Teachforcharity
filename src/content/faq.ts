/**
 * Every frequently asked question, in one place, split by who's asking. /faq shows them; the sitemap, FAQ structured
 * data and llms-full.txt read them from here. Answers are plain strings so they work in all of those. Student answers
 * are written for a 12-year-old: short, no jargon.
 */
export type FaqAudience = "parents" | "students" | "tutors";

export interface FaqItem {
  q: string;
  a: string;
}

export const FAQ_GROUPS: { id: FaqAudience; label: string; title: string; items: FaqItem[] }[] = [
  {
    id: "parents",
    label: "Parents",
    title: "For parents & guardians",
    items: [
      {
        q: "Does it really cost nothing?",
        a: "Yes. Lessons are free, always. There’s no fee, no subscription, and no payment information anywhere on the site. Nobody in the program ever asks you for money, and tutors aren’t allowed to accept money or gifts.",
      },
      {
        q: "Who can sign up?",
        a: "Middle schoolers in grades 6–8 who live in North Carolina. They don’t need to be in a school band or orchestra, but they do need their own instrument. If your child is in 5th grade or younger, or you live outside North Carolina, join the waitlist and we’ll email you if that changes.",
      },
      {
        q: "Who are the tutors?",
        a: "High school students in grades 9–12 who play in their school band or orchestra. Each one fills out a skills questionnaire and signs a tutor agreement, their own parent or guardian approves them, and an automated check reviews their account before any family can see them, then again every day. Tutors are volunteers, not certified teachers, and skill levels are self-reported; every profile says so. Any safety report pauses a tutor immediately.",
      },
      {
        q: "Can I see a tutor before I sign up?",
        a: "You can see a sample profile and a sample Sunday summary on the home page, and how many tutors are taking students for each instrument. Real tutor profiles only appear after a parent approves. That’s deliberate: nobody can browse tutors, or be browsed, without a parent’s OK.",
      },
      {
        q: "What does a parent need to do?",
        a: "If your child registered themselves, just open the email we sent you and tap “I approve.” If you’re registering them, confirm your email with a code, tell us their grade and instrument, and tap to approve: about two minutes. During each lesson, be home or nearby and reachable; you don’t need to sit in. From your account, or your private link, you can read every message, see every lesson, and report a concern or withdraw consent at any time.",
      },
      {
        q: "How long are lessons, and how many can my child have?",
        a: "You choose 30, 45 or 60 minutes, any quarter hour between 8 AM and 10 PM Eastern. A first request to a new tutor needs 12 hours’ notice (tutors are in class all day); once you’re working together, the tutor’s own notice applies, as little as 2 hours. There’s no limit on how many lessons a student can have over time, but up to 3 can be booked ahead with one tutor at once, one at a time or as a weekly run. After each lesson, book the next.",
      },
      {
        q: "Does my child get practice homework?",
        a: "Usually, yes. After a lesson the tutor can leave a few practice tasks and a note on your child’s Practice board, normally due before the next lesson. Some tasks are done once (“learn measures 20–40”); others are for every day (“long tones, 5 minutes a day”), and your child ticks those once a day. The tutor sees each day your child practised, and you can see everything too. What the tutor writes is checked by the same safety filter as messages.",
      },
      {
        q: "Can we try one lesson first?",
        a: "Yes. Every request can be a single lesson. Choosing “weekly” is optional, and you can cancel any upcoming lesson, or the rest of a weekly series, from your dashboard. No reason needed.",
      },
      {
        q: "What if the tutor doesn’t show up?",
        a: "Use “Report a concern” in your dashboard and choose “Missed lesson,” so the program team knows. If the tutor later logs that lesson as taught, the site asks your family to confirm it; answer “No” and it won’t count toward their hours, and the team reviews it. Then book again with the same tutor or a different one.",
      },
      {
        q: "Can we switch tutors?",
        a: "Yes, any time. Tell the program team and we’ll match you with someone else. You can cancel any upcoming lessons with your current tutor yourself, and you don’t have to explain. If something about a tutor worried you, please report it so we can look into it.",
      },
      {
        q: "How are students and tutors matched?",
        a: "A person on the program team makes every match. Same instrument first, always. Then we compare your child’s level with the levels each tutor wants to teach, when you’re both free, what your child wants to work on, and how they like to learn. We deliberately don’t favor the most experienced tutor: a patient tutor who loves teaching beginners is usually the better fit for a beginner. We also spread students across tutors so nobody gets overloaded.",
      },
      {
        q: "What if there’s no tutor for my child’s instrument?",
        a: "We only match your child with someone who teaches the same instrument, so we won’t offer a saxophone player to a clarinet student. Join the waitlist for your instrument, with or without an account, and we’ll email you once when a tutor who teaches it joins. Those lists show us which instruments to recruit for.",
      },
      {
        q: "Can we message the tutor?",
        a: "Yes, inside the site only. Phone numbers, emails, links, social media and inappropriate language are blocked automatically, and our own safety software (no outside AI services) checks messages for things like requests for secrecy, meeting in person or bullying. Something serious hides the message and pauses the tutor. Parents can read every message.",
      },
      {
        q: "Who runs this, and how do I reach a person?",
        a: "Teach for a Cause is a student-led volunteer program in North Carolina. The About page says who runs it. To reach the program team, use the Contact page; you don’t need an account. To report a concern, choose “Report a concern” there, or use the link on the Safety page. If someone is in immediate danger, call 911 first.",
      },
    ],
  },
  {
    id: "students",
    label: "Students",
    title: "For middle schoolers",
    items: [
      {
        q: "Is it really free?",
        a: "Yep. Free, every lesson. Nobody will ever ask you or your family for money.",
      },
      {
        q: "Who teaches me?",
        a: "A high schooler who plays your instrument in their school band or orchestra. They were in middle school band a few years ago, so they remember the hard parts.",
      },
      {
        q: "Can I sign up by myself?",
        a: "Yes, if you’re in grades 6–8. Tap “Register as a student,” type your name and email and your parent’s, and we’ll email your parent a button to say yes. Everything stays locked until they press it. Then tell us your instrument and we’ll match you with a tutor.",
      },
      {
        q: "What do I need for a lesson?",
        a: "Your instrument and its stuff (reeds, rosin, valve oil, sticks), the music you’re working on, a pencil, and a laptop or tablet with a camera. Set it up so your tutor can see your hands and how you’re sitting. A quiet room helps a lot.",
      },
      {
        q: "Will I get practice homework?",
        a: "Your tutor can leave a few things to practise on your Practice board, usually for before your next lesson. Tick a task when it’s done. For the “every day” ones, tick them each day you practise. Your tutor sees your ticks, and you’ll see a little streak for the days in a row you practise.",
      },
      {
        q: "Do I need a Google account?",
        a: "No. Lessons are on Google Meet, but you can join without an account: open the link, type your first name, and tap “Ask to join.” Your tutor lets you in. On a phone or tablet you’ll need the free Google Meet app.",
      },
      {
        q: "What if I’m nervous or I’m a total beginner?",
        a: "That’s normal, and it’s fine. Lots of tutors pick “beginners” as the level they want to teach. It’s just you and your tutor, so nobody else hears your mistakes.",
      },
      {
        q: "Will anyone record me?",
        a: "No. Lessons are never recorded, and tutors aren’t allowed to take screenshots.",
      },
      {
        q: "What if something feels weird?",
        a: "Tell your parent, and tap “Report a concern” in your dashboard. You can also stop the lesson. You won’t get in trouble, and the program team looks at every report.",
      },
    ],
  },
  {
    id: "tutors",
    label: "Tutors",
    title: "For high school tutors",
    items: [
      {
        q: "Who can tutor?",
        a: "High school students in grades 9–12 who play a band or orchestra instrument, with a parent or guardian who approves. You need a Google Meet link (a personal Google account works) and an hour or two a week.",
      },
      {
        q: "What happens after I sign up?",
        a: "Sign-up takes about two minutes. Then add your free times and Google Meet link, your parent approves with one tap from the email we send them, our automated account check reviews your profile (usually within minutes), and you’re live. Then pick a student who plays your instrument and ask to teach them. Your dashboard shows where you are and what’s next.",
      },
      {
        q: "Do the volunteer hours count for NHS, Tri-M or school?",
        a: "Every hour is logged by you, confirmed by the family and reviewed weekly by our nonprofit partner, and you can print your record or share a verification link. Whether those hours count toward a specific school or honor society requirement is up to that organization, so check with your advisor before you count on them.",
      },
      {
        q: "How many students do I have to take?",
        a: "As many as you want, from 1 to 8. You choose your instruments, the levels you want to teach and when you’re free, and you can pause taking new students any time.",
      },
      {
        q: "How do I give homework and know if my student practised?",
        a: "After a lesson (or while you log it) add practice tasks and a note; they land on your student’s Practice board at once. Mark a task “Daily” for everyday practice and your student ticks it once a day. Your Home page and My students show each student’s week day by day, and a student’s page shows the last two weeks task by task, so you can start the next lesson knowing what got practised.",
      },
      {
        q: "Do I need teaching experience?",
        a: "No. You need to play well enough to help someone a few years behind you, and to be patient. You pick the levels you’re comfortable teaching.",
      },
      {
        q: "What are the rules?",
        a: "Lessons only on your Google Meet link, never in person. Never record or screenshot a student. Keep every message on the site. Never accept money or gifts. Log lessons honestly. Report anything that feels off, right away.",
      },
    ],
  },
];

/** Every question, for structured data and llms-full.txt. */
export const ALL_FAQ: FaqItem[] = FAQ_GROUPS.flatMap((g) => g.items);
