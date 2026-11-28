# Revise — audit and roadmap

Audit date: 23 Nov 2026 (commit 1b844be). Codebase: ~5,800 lines of TypeScript/React, client-only PWA,
IndexedDB (Dexie v4 schema), no backend, no tests before this work.

## 1. What exists today

| Area | Current implementation | Verdict |
|---|---|---|
| Stack | React 19, Vite 8, Tailwind 4, Radix UI, Recharts, Dexie, vite-plugin-pwa, GitHub Pages | **Keep** — light, offline-first, cheap to host |
| Data | `subtopics` (learned/weak), `cards` (FSRS state per subtopic), `reviews`, `sessions`, `mocks`, `settings`; 4 non-destructive migrations + start-up `repairCards` | **Keep**, extend with optional fields only |
| Syllabus | Hard-coded text in `src/data/aa.ts`, `tx.ts` (Course → Chapter → Section → Subtopic), Study Hub links | **Keep** as built-in courses; add DB-stored courses for imports (Phase 4) |
| Spaced repetition | FSRS-5 default weights, 4 grades, one card per subtopic, exam-aware interval cap | **Keep core**, extend grading, confidence, timing, priority |
| Review queue | *Every* due card, every day; weak first, then lowest recall | **Replace** — caused the post-illness backlog wall |
| Learning quota | `remaining ÷ weighted days`, uncapped; grows without limit when behind | **Replace** with capacity-capped, backward-planned quota |
| Planning | Fixed phases (learn → revise at learn-by date → final 21 days), level-based minutes (L1–L5), days off ×2, short days | **Rework** around real availability, unavailable dates, contingency |
| Weakness | Auto weak flag (2× Hard/Again), quiz-missed links, chapter weak reasons | **Keep**, feed into mastery + priority |
| Mastery / readiness | "Readiness" = mean predicted recall over all subtopics; no statuses | **Replace** with evidence-based mastery statuses and a transparent readiness model |
| Practice | Logging only (minutes, chapter quiz scores, missed questions) | **Extend** (Phase 5) |
| Insights | Rule-based, ~15 rules, ranked | **Keep**, rewrite on top of new engine data |
| UI | Dark, green accent, 5-tab bottom nav, consistent components | **Redesign** (Phase 6) — keep component library, new tokens + navigation |
| Import | None | **New** (Phase 4) |
| Tests | None | **New** — unit tests for every engine module |

### Weaknesses found
1. **Backlog wall** — after missed days every overdue card is due at once; Today said "do these before new content".
2. **Unbounded quotas** — falling behind raises the daily learning target indefinitely instead of re-planning.
3. **Grades** — 4 FSRS grades; no partial recall, no confidence, no response time.
4. **Progress inflation** — "coverage" counts ticks; there is no evidence-based mastery.
5. **No real capacity model** — targets come from levels, not from the time you actually have; illness/holidays break streaks.
6. **Hard-coded syllabuses** — a new course needs a code change.
7. **Untested scheduling** — date maths and FSRS have no tests.

## 2. Roadmap

| Phase | Deliverable | Status |
|---|---|---|
| 1 Audit | This document | ✅ |
| 2 Core learning engine | Pure, tested engine modules (`src/engine`): richer review outcomes (incorrect / partial / difficult / complete / easy) + confidence + recall time; priority-scored review queue; **daily review capacity and recovery mode** (spread backlog, keep learning going, completion date, exam impact); evidence-based **mastery statuses** per subtopic and chapter | ✅ this release |
| 3 Exam planning | Availability per weekday, preferred session length, **unavailable dates** (illness/holiday, streak-safe), backward plan from exam date (learning → consolidation → practice → mocks → final revision + contingency), schedule status (ahead / on / slightly / significantly behind / at risk), capacity-capped quotas with re-planning options instead of piling on tasks | ✅ this release |
| 4 Document intelligence | Upload PDF / DOCX / PPTX / XLSX / text; client-side extraction of headings and structure → proposed hierarchy to review before accepting; page references; source vs generated vs own notes kept separate. **Decision needed**: AI generation (questions, summaries) requires an LLM — options below | Next |
| 5 Study experience | Session builder (learning, review, mixed, exam practice, consolidation) with step-by-step structure, end-of-session summary + recommendation, question bank for practice | Planned |
| 6 UI/UX | Muted violet/blue palette, refined typography and spacing, 8-section navigation (sidebar on desktop, 5 + More on mobile), dashboard with study timeline | Planned |
| 7 Analytics | Transparent exam readiness (factor breakdown), retention curves (e.g. "85% after 7 days"), calibration, question-type performance, workload trend | Partly in Phase 2–3, completed here |
| 8 Testing | End-to-end scenarios: missed days, large backlogs, exam date changes, time zones/DST | Unit tests from Phase 2; E2E here |

### Phase 4 decision: how to power AI features
The app has no server. Options:
- **A. No AI** — parse documents in the browser (pdf.js, docx/pptx/xlsx readers) and propose structure from headings/numbering. Accurate, private, free; no generated questions.
- **B. Bring your own key** — as A, plus optional question/summary generation by calling the Anthropic API directly from the browser with your own API key, stored only on your device. Every generated item is labelled and editable.
- **C. Small backend** — a hosted function holds the key. More moving parts and hosting cost.

Recommendation: **A first, then B** as an opt-in.

## 3. Review granularity decision (28 Nov 2026)

Question: review whole topics (sections) instead of subtopics to cut the number of reviews?
Measured on real data: a section review took 14.8 min vs 12.8 min for the same content as subtopic reviews
(4.04 subtopics × 3.2 min), and a section card is reviewed at the pace of its weakest subtopic, which on current
memory states means 1.6× the review load. Section cards would cost ~1.8× the review time.

Chosen instead — keep subtopic-level scheduling, cut review time:
- **Topic review screen**: due subtopics of one section are recalled together on one screen and graded individually.
- **Sibling bundling**: with spare capacity, subtopics of the same section due within 2 days come along early.
- **Adaptive target recall**: 85% while the exam is > 8 weeks away, 90% after (FSRS simulation: −23% reviews,
  end recall 95% → 94%). Time per review is re-measured from the log, so any saving flows into more new learning.

## 4. Engine design (Phases 2–3)

All engine code is pure functions in `src/engine/*`, taking `today` as an argument (no hidden clocks), so it is unit-testable.
Dates are local calendar days (`YYYY-MM-DD`), with arithmetic done at local noon so DST changes can't shift a day.

- `grading.ts` — outcome → FSRS grade, accuracy, whether to re-learn. *Partial* uses FSRS "Hard" memory update but reviews at
  half the interval, so the order is Incorrect < Partial < Difficult < Complete < Easy without breaking the memory model.
- `priority.ts` — review priority = forgetting risk (1 − R) + overdue ratio + weakness/lapses + first-review consolidation +
  foundation (earlier syllabus position) + exam weighting.
- `workload.ts` — daily review capacity from the day's available minutes and phase; picks the highest-priority reviews that fit,
  simulates the next days to give recovery length, completion date and impact; recovery mode when the backlog exceeds capacity.
- `mastery.ts` — per-subtopic status (Not started → Learning → Consolidating → Developing → Strong → Exam ready) from stability,
  recall accuracy, lapses, confidence and application evidence (quizzes/mocks); 0–100 score with its components.
- `planner.ts` — capacity calendar (availability, unavailable dates, short days), backward phase allocation with contingency,
  calibrated minutes per subtopic from your own logs, schedule status, capacity-capped daily quota and re-plan options.
