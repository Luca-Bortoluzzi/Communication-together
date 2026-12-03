import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateExercise, validateTest, validateExam, makeReport, isSafeRelPath } from '../tools/validate.mjs';

const topics = new Set(['numpy', 'pandas']);
const goodEx = () => ({
  id: 'ex1', status: 'draft', topics: ['numpy'], points: 2, text: 'Shape?', source: 'ML4N Exam 28/01/2025, Exercise 9',
  solution_author: 'ai',
  parts: [{ label: 'A', type: 'choice', multiple: false, options: [{ id: 'a', text: '(100, 5)' }, { id: 'b', text: '(5, 100)' }], correct: ['a'], solution: 'Rows are samples.' }],
});
const run = (mutate, extra = {}) => {
  const ex = goodEx();
  mutate(ex);
  const r = makeReport();
  validateExercise(ex, { where: 'ex', topics, fileExists: () => false, report: r, ...extra });
  return r;
};
const hasError = (r, re) => assert.ok(r.errors.some((e) => re.test(e)), `expected error ${re}, got ${JSON.stringify(r.errors)}`);

test('a well-formed exercise passes', () => {
  const r = run(() => {});
  assert.deepEqual(r.errors, []);
});

test('missing required fields', () => {
  hasError(run((e) => delete e.source), /source is required/);
  hasError(run((e) => delete e.solution_author), /solution_author/);
  hasError(run((e) => (e.status = 'live')), /status must be/);
  hasError(run((e) => delete e.points), /points must be/);
  hasError(run((e) => (e.parts = [])), /parts must be/);
});

test('unknown part type', () => hasError(run((e) => (e.parts[0].type = 'essay')), /unknown part type "essay"/));
test('unknown topic', () => hasError(run((e) => (e.topics = ['quantum'])), /unknown topic "quantum"/));
test('correct id not among the options', () => hasError(run((e) => (e.parts[0].correct = ['z'])), /"z" is not among the options/));
test('single choice with two correct ids', () => hasError(run((e) => (e.parts[0].correct = ['a', 'b'])), /exactly one correct/));
test('duplicate option ids', () => hasError(run((e) => (e.parts[0].options[1].id = 'a')), /duplicate option id/));
test('non-boolean true/false answer', () =>
  hasError(run((e) => (e.parts = [{ type: 'true_false', statements: [{ text: 'x', answer: 'true' }], solution: 's' }])), /boolean/));
test('numeric expected 0 without abs_tol', () =>
  hasError(run((e) => (e.parts = [{ type: 'numeric', numeric: [{ value: 0 }], solution: 's' }])), /abs_tol/));
test('numeric value not a number', () =>
  hasError(run((e) => (e.parts = [{ type: 'numeric', numeric: [{ value: '0.5' }], solution: 's' }])), /finite number/));
test('part points exceeding exercise points', () => hasError(run((e) => (e.parts[0].points = 5)), /exceed/));
test('missing image file', () => hasError(run((e) => (e.images = [{ src: 'img/nope.png', alt: 'x' }])), /file not found/));
test('image path escaping the folder', () => hasError(run((e) => (e.images = [{ src: 'img/../../x.png', alt: 'x' }])), /under img\//));
test('published exercise without solution', () =>
  hasError(run((e) => { e.status = 'published'; delete e.parts[0].solution; }), /solution is required/));

test('test file: duplicate ids, id/file mismatch, official without date', () => {
  const r = makeReport();
  validateTest({ id: 'x', kind: 'official', title: 'T', duration_min: 90, exercises: [goodEx(), goodEx()] },
    { where: 't', expectedId: 'y', topics, fileExists: () => true, report: r });
  hasError(r, /duplicate exercise id "ex1"/);
  hasError(r, /must match the file name/);
  hasError(r, /official tests need a date/);
});

test('exam.json: group with unknown topic, bad TF mode', () => {
  const r = makeReport();
  validateExam({ id: 'ml4n', name: 'ML4N', duration_min: 90, total_points: 32, tests: [], topics: [{ id: 'numpy', label: 'NumPy' }],
    grading: { true_false: { mode: 'half' } }, generated_structure: [{ id: 'g', label: 'G', topics: ['pandas'] }] },
    { where: 'e', expectedId: 'ml4n', fileExists: () => true, report: r });
  hasError(r, /unknown topic "pandas"/);
  hasError(r, /mode must be/);
});

test('isSafeRelPath', () => {
  assert.equal(isSafeRelPath('img/a.png', 'img'), true);
  assert.equal(isSafeRelPath('img/sub/a.png', 'img'), true);
  for (const p of ['/img/a.png', 'img/../a.png', 'http://x/img/a.png', 'notes/a.pdf', 'img', 'img\\a.png', 'img//a.png'])
    assert.equal(isSafeRelPath(p, 'img'), false, p);
});

test('numeric accept must be an array of finite numbers', () =>
  hasError(run((e) => (e.parts = [{ type: 'numeric', numeric: [{ value: 1, accept: ['2'] }], solution: 's' }])), /accept/));

test('exam.json: a notes-only exam needs no duration, points, topics or generated structure', () => {
  const r = makeReport();
  validateExam({ id: 'ivpl', name: 'IVPL', tests: [], notes: [{ title: 'Summary', file: 'notes/a.pdf' }] },
    { where: 'e', expectedId: 'ivpl', fileExists: () => true, report: r });
  assert.deepEqual(r.errors, []);
});

test('exam.json: an exam with neither tests nor notes is an error', () => {
  const r = makeReport();
  validateExam({ id: 'x', name: 'X', tests: [] }, { where: 'e', expectedId: 'x', fileExists: () => true, report: r });
  hasError(r, /needs at least one test, one note or an info text/);
});

test('exam.json: an info-only exam is valid, and info must be non-empty markdown', () => {
  const ok = makeReport();
  validateExam({ id: 'cs', name: 'CS', tests: [], info: '## Exam\n2 hours' }, { where: 'e', expectedId: 'cs', fileExists: () => true, report: ok });
  assert.deepEqual(ok.errors, []);
  for (const info of ['', '   ', 42, ['x']]) {
    const r = makeReport();
    validateExam({ id: 'cs', name: 'CS', tests: [], notes: [{ title: 'N', file: 'notes/a.pdf' }], info },
      { where: 'e', expectedId: 'cs', fileExists: () => true, report: r });
    hasError(r, /info must be a non-empty string/);
  }
});

test('exam.json: an exam with tests still needs duration, points, topics and generated structure', () => {
  const r = makeReport();
  validateExam({ id: 'x', name: 'X', tests: ['t1'] }, { where: 'e', expectedId: 'x', fileExists: () => true, report: r });
  hasError(r, /duration_min/);
  hasError(r, /total_points/);
  hasError(r, /topics must be/);
  hasError(r, /generated_structure/);
});

test('exam.json: optional fields of a notes-only exam are still checked when present', () => {
  const r = makeReport();
  validateExam({ id: 'x', name: 'X', tests: [], duration_min: -5, notes: [{ title: 'N', file: 'notes/a.pdf' }],
    topics: [{ id: 'a', label: 'A' }], generated_structure: [{ id: 'g', label: 'G', topics: ['zzz'] }] },
    { where: 'e', expectedId: 'x', fileExists: () => true, report: r });
  hasError(r, /duration_min/);
  hasError(r, /unknown topic "zzz"/);
});
