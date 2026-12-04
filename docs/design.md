# Communication-together: design

Static exam-preparation site for Communication Engineering students, served as-is by
GitHub Pages (repo `Luca-Bortoluzzi/Communication-together`). No accounts, no backend,
no build step. Content is JSON, added by the admin with the help of Claude.

## Anti-goals (failures even if the site "works")

1. A wrong solution published as correct. Everything AI-written is `"status": "draft"`
   until the admin reviews and publishes it.
2. A correct numeric answer marked wrong because of comma vs dot, fractions or
   scientific notation.
3. An attempt lost on page reload.
4. A practice test presented as an official exam.
5. A site that only its builder can update.

## Architecture

```
index.html                 CDN libs pinned with SRI, CSP, app.js as ES module
assets/js/
  numeric.js    pure  parse "0,45", "3/4", "1.2e-3"; tolerance check
  grading.js    pure  part points, per-part grading, attempt totals
  storage.js    pure  localStorage wrapper with try/catch + in-memory fallback
  attempt.js    pure  create / resume / save / submit-once / results history
  data.js       pure  visibility (drafts), sections, exam-page sections; fetch helpers
  generate.js   pure  generated exam with seeded RNG
  markdown.js   pure  protectMath (+ browser renderMarkdown: marked → DOMPurify → KaTeX)
  app.js        DOM   hash router and views
assets/css/style.css   tokens, light/dark, mobile-first
content/
  exams.json                      list of exams (home tiles)
  <exam>/exam.json                exam config, topics, generated structure, notes, test list
  <exam>/tests/<test-id>.json     one file per test
  <exam>/img/, <exam>/notes/      figures and PDF notes
tools/validate.mjs     content validator (CLI + exported pure checks)
tests/*.test.mjs       node --test, no dependencies
```

Pinned libraries: marked 12.0.2, DOMPurify 3.1.6, KaTeX 0.16.11, highlight.js 11.9.0
(SRI hashes in `index.html`). If a CDN is down, text is shown escaped instead of
rendered; grading still works.

### Routes

| Hash | View |
|---|---|
| `#/` | home, one tile per exam |
| `#/exam/:id` | Notes, Past exams, Practice tests, Generated exam, My results |
| `#/exam/:id/test/:testId` | test intro, start / resume |
| `#/exam/:id/generated` | generated-exam setup |
| `#/exam/:id/topic/:topicId` | topic practice setup ("Train by topic") |
| `#/exam/:id/attempt/:attemptId` | running attempt with timer |
| `#/exam/:id/result/:attemptId` | score, corrections, solutions, self-assessment |

`?preview=1` (also accepted inside the hash) turns on preview mode: drafts are shown
with a DRAFT label, `admin_notes` are visible, and preview attempts are stored apart.

### Storage (localStorage, prefix `ct:v1:`)

- `attempt:<id>`: answers, self-assessment, `startedAt`, `durationMin`, `submitted`, result
- `active:<exam>:<slot>[:preview]`: running attempt for a test, for `generated`, or for a topic
  practice (`drill:<topicId>`: the colon can never appear in a test id, so slots never collide)
- `results`: summaries, newest first (max 200)
- `theme`: auto / light / dark

Remaining time is always `startedAt + duration − now`, so reloads and background tabs
are correct. Submission re-reads the stored attempt and refuses if already submitted
(timer firing twice, two tabs). If storage throws, data lives in memory and a banner
warns that a reload will lose it.

## Data model

### `content/exams.json`
```json
{ "exams": [{ "id": "ml4n", "name": "Machine Learning for Networking", "short": "ML4N", "description": "…" }] }
```

### `content/<exam>/exam.json`
```json
{
  "id": "ml4n", "name": "…", "short": "ML4N", "duration_min": 90, "total_points": 32,
  "grading": { "true_false": { "mode": "equal_split", "wrong_penalty": 0 } },
  "topics": [{ "id": "numpy", "label": "NumPy" }],
  "generated_structure": [
    { "id": "tf", "label": "True / False", "count": 4, "part_type": "true_false" },
    { "id": "numpy", "label": "NumPy", "count": 1, "topics": ["numpy"] }
  ],
  "notes": [{ "title": "…", "file": "notes/x.pdf", "description": "…" }],
  "tests": ["2025-01-28", "sim-a"]
}
```
**Exam info.** Optional `info` (Markdown, rendered through `markdown.js`) is shown first on
the exam page as "About the exam": format, grading, rules collected by students.

**Notes-only and info-only exams.** An exam with `"tests": []` needs only `id`, `name` and at
least one note or an `info` text; `duration_min`, `total_points`, `topics` and `generated_structure` become optional
(still validated when present). Its page shows only the Notes section
plus "About the exam" if it has `info` (`examSections()` in `data.js`); the test sections
appear once a test is listed.

`grading.true_false.mode` is `equal_split` (points / statements per right answer, minus
`wrong_penalty` × share per wrong answer, never below 0) or `all_or_nothing`.

### `content/<exam>/tests/<id>.json`
```json
{
  "id": "2025-01-28", "kind": "official", "title": "ML4N Exam – January 28, 2025",
  "date": "2025-01-28", "duration_min": 90, "total_points": 32, "source_pdf": "…",
  "exercises": [ … ]
}
```
`kind`: `official` (needs `date`) → Past exams; `sample` → Past exams with "Sample"
label; `practice` → Practice tests, always labelled "AI-generated". An optional `focus` (array of topic
ids) lists a practice test under "Topic simulations" with its topics shown.

### Exercise
| Field | Notes |
|---|---|
| `id` | unique in the test, `[a-z0-9-]` |
| `status` | `draft` or `published`; only the admin sets `published` |
| `topics` | ids from `exam.json`; **the first is the primary topic** and picks the generated-exam group |
| `points` | from the PDF |
| `text` | Markdown, `$…$` / `$$…$$` KaTeX, fenced code with language |
| `images` | `[{ "src": "img/…png", "alt": "…" }]` |
| `parts` | see below |
| `source` | e.g. "ML4N Exam 28/01/2025, Exercise 7" |
| `solution_author` | `ai` or `admin` |
| `admin_notes` | optional, shown only in preview |

### Parts
Common: `label`, `type`, optional `text`, optional `points`, `solution` (Markdown).
Exercise points not assigned to parts are split equally among parts without `points`.

| Type | Extra fields | Grading |
|---|---|---|
| `true_false` | `statements: [{text, answer: bool, explanation}]` | per `exam.json` rule |
| `choice` | `multiple`, `options: [{id, text}]`, `correct: [ids]` | right only if the selected set equals `correct` |
| `numeric` | `numeric: [{label, value, unit?, rel_tol?, abs_tol?, accept?}]` | each field = equal share; `rel_tol` default 0.02; `abs_tol` required when value is 0; `accept` lists other values that are also right (another valid convention, opposite eigenvector sign) |
| `open` | — | not graded; after submitting the student self-assesses 1 / 0.5 / 0 × points |

Use `numeric` only when the answer is uniquely determined. If it depends on a free
choice of the student (their split, their metric, their design), use `open`.

### Score
`automatic / gradable` + `self-assessed / open total` → `estimated / total`, rounded to 2
decimals (e.g. "24.5 / 32 estimated"). Self-assessment is shown separately.

## Numeric input rules
Accepted: `0.45`, `0,45`, `.45`, `-0.5`, `+2`, `3/4`, `1.2e-3`, `1,2e-3`, Unicode minus,
surrounding spaces. A comma is always a decimal separator: `1,000` reads as 1;
thousands separators (`1.000,5`, `1,000,000`, `1 000`) are rejected. The UI shows
"Read as: …" under the field.

## Generated exam
Groups from `generated_structure` in order. A `part_type` group takes exercises whose
parts are all of that type; a `topics` group takes exercises whose primary topic is
listed (and that are not in a `part_type` group). Draws without replacement, so no
exercise repeats. Practice tests only if the student ticks the option. Groups with too
few published exercises are skipped and listed at the top of the attempt.

## Topic practice
"Train by topic" (shown when the exam has a `generated_structure`) lists every topic with its
number of visible exercises (primary or secondary topic). A topic practice (`topicDrill()` in
`generate.js`) draws, without repeats and from every test kind, as many exercises as the real
exam has (sum of the group counts), or all of them if fewer; its time is the real exam pace
(`duration_min × points / total_points`, at least 5 minutes). Attempts have kind `topic`.

## Security
All content Markdown is sanitized by DOMPurify; KaTeX runs with `trust: false`; all
other text is set with `textContent`. Ids from the URL are checked against
`[a-z0-9-]` before fetching. CSP limits scripts to self + the two pinned CDNs.
