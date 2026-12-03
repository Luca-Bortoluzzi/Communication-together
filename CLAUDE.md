# Communication-together — instructions for Claude

Static exam-prep site for GitHub Pages. Everything (site text, content, docs, agent
reports) is in **English**. Full design: `docs/design.md`.

## Hard rules
- Never set `"status": "published"` on an exercise you wrote: only the admin does,
  after review. AI-written solutions have `"solution_author": "ai"`.
- `kind: "practice"` for simulations and thematic sets; `official` only with a date.
- No dependencies, no build step: the repo must stay servable as-is by GitHub Pages.
  CDN libraries stay pinned with SRI hashes in `index.html`.
- Grading, timing, storage and visibility logic lives in pure modules under
  `assets/js/` with tests in `tests/`. Change them test-first.
- Render content only through `markdown.js` (DOMPurify); otherwise use `textContent`.

## Commands
- `npm test` (= `node --test tests/*.test.mjs`)
- `node tools/validate.mjs` (add `--strict` to fail on warnings)
- `python3 -m http.server 8000` then open http://localhost:8000/?preview=1

## Adding content (admin workflow)
1. Give Claude the PDF → agent `exam-pdf-extractor` writes `content/<exam>/tests/<id>.json`
   (drafts) and adds the id to `tests` in `exam.json`.
2. Agent `solution-verifier` re-solves the drafts independently and reports
   CONFIRMED / WRONG / DOUBTFUL.
3. The admin checks with `?preview=1` (DRAFT labels, `admin_notes` visible), fixes,
   then sets `"status": "published"` exercise by exercise.
4. `npm test && node tools/validate.mjs`, commit, push: GitHub Pages updates.

A new exam: add it to `content/exams.json`, create `content/<id>/exam.json` with
topics, `generated_structure`, notes and `tests`.
