# Communication-together

Project created based on the fact that we are all in the same sh*t.

A free, static website to prepare the exams of Communication Engineering: past exams,
AI-generated practice tests, topic practice and a generated exam with the real structure, with a 90-minute
timer, automatic grading of true/false, multiple-choice and numeric answers, and model
solutions for open questions. No account: your attempts and results stay in your browser.

**Current exams:** ML4N (Machine Learning for Networking), SPMA (Signal Processing:
Methods and Algorithms), IVPL (Image and Video Processing and Learning, notes only for now),
CS (Communication Systems, exam information only for now), CNDC (Computer Network Design
and Control, oral-exam simulations and numeric exercise sets).

## For students
Open the site, pick an exam, start a test. Answers are saved as you type (you can
reload); the test is submitted automatically when the time is up. Numeric answers
accept `0.45`, `0,45`, `3/4` or `1.2e-3`. AI-generated practice tests are always labelled
as such. Solutions are written by students and may contain mistakes: report them!

## For maintainers
- Run locally: `python3 -m http.server 8000` → http://localhost:8000 (add `?preview=1`
  to see drafts).
- Tests: `npm test`. Content check: `node tools/validate.mjs`.
- How content is added and reviewed: Design and data model:
  `docs/design.md`.
- Deploy: GitHub Pages from the `main` branch root (Settings → Pages). No build.

## License
MIT, see `LICENSE`. Course PDFs and notes belong to their authors.
