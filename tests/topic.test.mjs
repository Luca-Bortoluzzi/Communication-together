import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topicDrill, topicCounts } from '../assets/js/generate.js';
import { KIND_LABEL, examSections, splitPractice } from '../assets/js/data.js';
import { validateTest, makeReport } from '../tools/validate.mjs';

const ex = (id, topics, points = 2, status = 'published') => ({ id, status, points, topics, parts: [{ type: 'open' }] });
const exam = {
  duration_min: 60, total_points: 30,
  topics: [{ id: 'dsp', label: 'DSP' }, { id: 'est', label: 'Estimation' }, { id: 'none', label: 'Empty' }],
  generated_structure: [{ id: 'g1', label: 'A', count: 3, topics: ['dsp'] }, { id: 'g2', label: 'B', count: 2, topics: ['est'] }],
};
const tests = [
  { id: 'o1', kind: 'official', exercises: [ex('a', ['dsp']), ex('b', ['est', 'dsp']), ex('c', ['dsp'], 2, 'draft')] },
  { id: 'p1', kind: 'practice', exercises: [ex('a', ['dsp']), ex('d', ['dsp']), ex('e', ['dsp']), ex('f', ['dsp']), ex('g', ['dsp']), ex('h', ['est'])] },
];

test('topic drill: any topic position matches, all kinds used, drafts only in preview, no repeats', () => {
  for (let seed = 1; seed < 40; seed++) {
    const d = topicDrill(exam, tests, 'dsp', { seed });
    const keys = d.refs.map((r) => `${r.testId}/${r.exId}`);
    assert.equal(new Set(keys).size, keys.length);
    assert.ok(!keys.includes('o1/c'), 'draft never picked without preview');
    assert.ok(keys.every((k) => ['o1/a', 'o1/b', 'p1/a', 'p1/d', 'p1/e', 'p1/f', 'p1/g'].includes(k)));
    assert.equal(d.available, 7);
  }
  assert.equal(topicDrill(exam, tests, 'dsp', { seed: 1, preview: true }).available, 8);
});

test('topic drill: as many questions as the real exam (sum of group counts), fewer if not available', () => {
  assert.equal(topicDrill(exam, tests, 'dsp', { seed: 3 }).refs.length, 5);
  const est = topicDrill(exam, tests, 'est', { seed: 3 });
  assert.equal(est.refs.length, 2);
  assert.equal(topicDrill(exam, tests, 'none', { seed: 3 }).refs.length, 0);
});

test('topic drill: time is proportional to points at the real exam pace, at least 5 minutes', () => {
  const d = topicDrill(exam, tests, 'dsp', { seed: 5 }); // 5 questions x 2 pts = 10 pts of 30 in 60 min
  assert.equal(d.points, 10);
  assert.equal(d.durationMin, 20);
  const tiny = topicDrill({ ...exam, generated_structure: [{ id: 'g', label: 'x', count: 1, topics: ['dsp'] }], total_points: 300 }, tests, 'dsp', { seed: 5 });
  assert.equal(tiny.durationMin, 5);
});

test('topic counts list every exam topic with the number of visible exercises', () => {
  assert.deepEqual(topicCounts(exam, tests, false), [
    { id: 'dsp', label: 'DSP', count: 7 }, { id: 'est', label: 'Estimation', count: 2 }, { id: 'none', label: 'Empty', count: 0 },
  ]);
});

test('practice tests are labelled AI-generated; topic practice has its own label', () => {
  assert.match(KIND_LABEL.practice, /AI-generated/);
  assert.doesNotMatch(KIND_LABEL.practice, /unofficial/i);
  assert.ok(KIND_LABEL.topic);
});

test('exam page has a "Train by topic" section after the practice tests', () => {
  assert.deepEqual(examSections({ tests: ['a'], generated_structure: [{ id: 'g' }] }),
    ['notes', 'past', 'practice', 'topics', 'generated', 'results']);
  assert.deepEqual(examSections({ tests: [] , notes: [{}] }), ['notes']);
});

test('practice tests with a focus are listed apart, grouped as topic simulations', () => {
  const s = splitPractice([{ id: 'sim-1' }, { id: 'topic-x', focus: ['dsp'] }, { id: 'sim-2', focus: [] }]);
  assert.deepEqual(s.full.map((t) => t.id), ['sim-1', 'sim-2']);
  assert.deepEqual(s.focused.map((t) => t.id), ['topic-x']);
});

test('validator: focus must be a non-empty array of known topics', () => {
  const base = { id: 't', kind: 'practice', title: 'T', duration_min: 60,
    exercises: [{ id: 'q1', status: 'draft', topics: ['dsp'], points: 2, text: 'x', source: 's', solution_author: 'ai', parts: [{ type: 'open', solution: 's' }] }] };
  const run = (focus) => {
    const r = makeReport();
    validateTest({ ...base, focus }, { where: 't', expectedId: 't', topics: new Set(['dsp']), fileExists: () => true, report: r });
    return r.errors;
  };
  assert.deepEqual(run(['dsp']), []);
  assert.ok(run(['zzz']).some((e) => /focus: unknown topic "zzz"/.test(e)));
  assert.ok(run([]).some((e) => /focus must be a non-empty array/.test(e)));
  assert.ok(run('dsp').some((e) => /focus must be a non-empty array/.test(e)));
});

test('topic practice slot can never collide with a test id; retry link follows the attempt kind', async () => {
  const { drillSlot, retryHref } = await import('../assets/js/data.js');
  assert.equal(drillSlot('compression'), 'drill:compression');
  assert.doesNotMatch(drillSlot('compression'), /^[a-z0-9][a-z0-9-]*$/); // test ids always match this
  assert.equal(retryHref('ivpl', { kind: 'topic', slot: 'drill:compression', meta: { topic: 'compression' } }), '#/exam/ivpl/topic/compression');
  assert.equal(retryHref('ivpl', { kind: 'practice', slot: 'topic-compression' }), '#/exam/ivpl/test/topic-compression');
  assert.equal(retryHref('ivpl', { kind: 'generated', slot: 'generated' }), '#/exam/ivpl/generated');
  assert.equal(retryHref('spma', { kind: 'official', slot: 'mock-1' }), '#/exam/spma/test/mock-1');
});

test('topic drill reports the real exam size; without total_points the pace comes from the exam duration', () => {
  assert.equal(topicDrill(exam, tests, 'est', { seed: 3 }).size, 5);
  const noPoints = topicDrill({ ...exam, total_points: undefined }, tests, 'dsp', { seed: 3 });
  assert.equal(noPoints.refs.length, 5);
  assert.equal(noPoints.durationMin, 60); // full-size drill = full exam time
  const half = topicDrill({ ...exam, total_points: 0 }, tests, 'est', { seed: 3 }); // 2 of 5 questions
  assert.equal(half.durationMin, 24);
});

test('"Train by topic" needs a generated structure (the real exam size); exam without one has no topic section', () => {
  assert.deepEqual(examSections({ tests: ['a'] }), ['notes', 'past', 'practice', 'results']);
});

test('validator: duplicate focus ids, and a test called "generated" (reserved attempt slot)', () => {
  const base = { id: 'generated', kind: 'practice', title: 'T', duration_min: 60, focus: ['dsp', 'dsp'],
    exercises: [{ id: 'q1', status: 'draft', topics: ['dsp'], points: 2, text: 'x', source: 's', solution_author: 'ai', parts: [{ type: 'open', solution: 's' }] }] };
  const r = makeReport();
  validateTest(base, { where: 't', expectedId: 'generated', topics: new Set(['dsp']), fileExists: () => true, report: r });
  assert.ok(r.errors.some((e) => /focus: duplicate topic "dsp"/.test(e)), JSON.stringify(r.errors));
  assert.ok(r.errors.some((e) => /"generated" is reserved/.test(e)), JSON.stringify(r.errors));
});
