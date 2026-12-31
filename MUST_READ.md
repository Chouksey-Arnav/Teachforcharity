# MUST READ — before any UI/UX change

**The app has two looks, and only two.**

- **The public site, sign-in and onboarding** use the HeyLemon (heylemon.ai) landing-page design system: its fonts, type scale, colors, shapes and animations (sections 1 to 5 below).
- **Everything after sign-in** (the dashboards for students, parents, tutors and reviewers, and the admin console) uses the quieter **app interior** (section 6), inspired by kolly.ai's app: white pages, a light grey sidebar, hairline cards, sans-serif headings and no glow. It is built from the same tokens and components, re-tuned inside `.app-shell`.

Don't introduce a third look. If a new screen needs something neither has, build it from these parts.

AI agents and contributors: this file is a rule, not a suggestion. If a change you're asked to make conflicts with it, say so before making it.

## 1. Fonts and typography

Loaded once in `src/app/layout.tsx` with `next/font`. Don't add other font families.

| Role | Font | How to use it |
|---|---|---|
| Headlines | **Source Serif 4** (`--font-serif`) | `className="display"`. Put the emphasized word in `<em>`, which renders italic ("Was *Maya* there?"). This italic accent is HeyLemon's signature, so use it once per headline, not everywhere. |
| Body and UI text | **Inter** (`--font-sans`) | The default. Body 14–16px, `text-ink-2` or `text-muted` for secondary text. |
| Labels and eyebrows | **Geist Mono** (`--font-mono`) | `className="eyebrow"`: 11.5px, uppercase, 0.16em tracking, forest green. Use it above headings and for small meta lines (`font-mono text-[11px] uppercase tracking-[0.14em]`). |

Type scale: page titles `display text-4xl`–`text-5xl`; card titles `display text-[22px]`–`text-3xl`; dialogs `display text-[28px]`. Headlines use `text-wrap: balance` (already global).

## 2. Color

Use the tokens in `src/app/globals.css` (`@theme` and `--lm-*`). Never hard-code new hex values.

- Paper and cream backgrounds: `bg-paper`, `bg-paper-2`, `bg-cream`; cards `bg-card` with `border-line`.
- Ink text: `text-ink`, `text-ink-2`, `text-muted`, `text-faint` (all pass WCAG AA on paper).
- Glow accent (lemon): `bg-glow`, `brass-*`. Success: `pine-*` / `bg-mint`. Danger: `clay-*`. Soft accents: `peach`, `lilac`.

## 3. Shapes and surfaces

- **Buttons are pills.** Always use `Button` / `LinkButton` from `src/components/ui/button.tsx`: `primary` (ink pill), `secondary` (frosted glass), `brass` (glow), `ghost`, `danger`. Don't hand-roll button styles.
- Cards: `rounded-2xl` to `rounded-[28px]`, `shadow-card`, lifting to `shadow-lift` on hover. Dialogs: `rounded-[28px] shadow-pop` with a blurred ink backdrop.
- Inputs: `Field`, `Input`, `Select`, `Textarea` from `src/components/ui/field.tsx` (focus ring is the glow color).
- Notices, badges and empty states: `Notice`, `Badge`, `Empty`.
- Frosted glass and the painted sky wash (`lm-wash`) are for page chrome, not content cards.

## 4. Animation

HeyLemon motion is soft and springy, never flashy. Use only these:

| Motion | Use |
|---|---|
| `animate-rise` (0.6s, `--lm-ease`) | Cards, notices and dialogs entering. |
| `animate-fade` (0.3s) | Panels expanding inside a card. |
| Spring hover lift (`--lm-spring`, built into `Button`) | Anything pressable: `hover:-translate-y-px`, `active:scale-[0.97]`. |
| Scroll reveal (`.rv`, `src/components/landing/reveal.tsx`) | Public-site sections only. |
| Landing demo motion (`landing.module.css`: `pop`, `fadeUp`, `hlSweep`, caret blink) | Landing/product demos only. |
| Landing scenes (`src/components/landing/motion.module.css`, table below) | The home page only, one of each. |

The home page's scenes, each with one job. Don't add a second pinned scene or a second canvas: two big effects compete and neither gets noticed.

| Scene | Where | What it says |
|---|---|---|
| `TiltWords`, `staffDraw`, `useLean` | Hero | Headline words swing up, the staff writes itself in, the example leans toward the mouse. |
| `HowScene` | How it works | The one pinned scene: scrolling walks sideways through the three steps, dark room to light. Phones and short windows get the plain grid. |
| `Decode` | "It's the code." | Letters flicker like code, then lock. |
| `SoundRing`, `lit` | Dark numbers section | The one canvas: a ring of sound. Light crosses the headline once. |
| `dawn`, `HourWires` | For tutors | Stage lights come up on the band; three people's wires meet at one verified hour. |
| `CardFan` | Last section | Instrument photos open like a hand of cards. |

Every animation must respect `prefers-reduced-motion` (handled globally in `globals.css`; don't override it).

## 5. Checklist for every UI pull request

- [ ] Headlines use `display`, labels use `eyebrow`, text is Inter (public pages render these in Source Serif 4 and Geist Mono; signed-in pages render them per section 6).
- [ ] Only theme tokens; no new hex colors, fonts or shadows.
- [ ] Buttons are the shared pill `Button`; inputs are the shared `Field` components.
- [ ] Entry animation is `animate-rise` or `animate-fade`, and reduced motion still works.
- [ ] On the home page, `tests/e2e/landing-motion.mjs` passes.
- [ ] It looks right at 375px wide with no horizontal scroll, and in print where relevant.
- [ ] Text contrast is AA or better (run `tests/e2e/a11y.mjs`).

## 6. App interior (signed-in pages)

The dashboard layout (`src/app/dashboard/layout.tsx`) and the admin console layout (`src/app/admin/(console)/layout.tsx`) wrap everything in `.app-shell` (`src/app/globals.css`, "App interior"). Inside it the same tokens mean different things, so pages need no changes of their own:

| Token or class | Inside `.app-shell` |
|---|---|
| `bg-paper` / `bg-paper-2` | white page / light grey sidebar and wells |
| `display`, `lm-h3`, `font-serif` | Inter, semibold, no italic accent. Page titles are `display text-[clamp(26px,2.6vw,30px)]` (use `PageHeader` / `AdminPage`) |
| `eyebrow` and small `font-mono uppercase` labels | small sentence-case grey labels |
| `shadow-card`, `rounded-2xl` | a hairline-weight shadow, 14px corners: cards read as bordered lists, not floating tiles |
| `bg-glow` | a neutral grey chip, not lemon. Counts and badges are ink pills with white text |
| `lm-wash`, `lm-frost` | no painted sky; frost becomes a plain white bordered card |
| Sidebar rows | `app-nav-item` (8px corners, grey fill when active) and `app-nav-label` group labels |

The admin console adds `.admin-compact` on top of `.app-shell`: the same look at a denser spacing (smaller sidebar rows, tighter cards and headers) for quick checks and quick actions. Use the admin components in `src/components/admin/ui.tsx` (`AdminPage`, `Panel`, `Stat`, `QuickActions`, `JumpBar`) rather than new spacing.

The wordmark stays serif (`.wordmark`). Buttons are still the shared ink pills. Don't hard-code colors to fight the scope; if something reads wrong inside it, fix the scope in `globals.css`.

## Reference

- The live system: `src/app/globals.css`, `src/components/ui/*`, `src/components/landing/*`.
- The source of the look: https://heylemon.ai (cream paper, ink pills, serif headlines with an italic accent word, mono eyebrows, numbered 01/02/03 steps, soft floating cards).
