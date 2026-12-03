import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partPoints, gradePart, gradeAttempt, roundScore } from '../assets/js/grading.js';

const tf = (answers) => ({ type: 'true_false', statements: answers.map((a, i) => ({ text: `s${i}`, answer: a })) });

test('part points: explicit kept, rest split equally', () => {
  assert.deepEqual(partPoints({ points: 4, parts: [{}, {}] }), [2, 2]);
  assert.deepEqual(partPoints({ points: 5, parts: [{ points: 3 }, {}, {}] }), [3, 1, 1]);
  assert.deepEqual(partPoints({ points: 2, parts: [{ points: 2 }] }), [2]);
});

test('true_false equal split, no penalty, unanswered = 0', () => {
  const p = tf([true, false, true, false, true]);
  const r = gradePart(p, [true, true, null, false, true], 2);
  assert.equal(r.score, 1.2); // 3 right x 0.4
  assert.deepEqual(r.items.map((i) => i.correct), [true, false, null, true, true]);
});

test('true_false with penalty never goes below 0', () => {
  const p = tf([true, true]);
  assert.equal(gradePart(p, [false, false], 2, { mode: 'equal_split', wrong_penalty: 1 }).score, 0);
  assert.equal(gradePart(p, [true, false], 2, { mode: 'equal_split', wrong_penalty: 0.5 }).score, 0.5);
});

test('true_false all_or_nothing override', () => {
  const p = tf([true, false]);
  assert.equal(gradePart(p, [true, false], 2, { mode: 'all_or_nothing' }).score, 2);
  assert.equal(gradePart(p, [true, null], 2, { mode: 'all_or_nothing' }).score, 0);
});

test('choice: correct only if the selected set equals correct', () => {
  const p = { type: 'choice', multiple: true, options: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], correct: ['a', 'c'] };
  assert.equal(gradePart(p, ['c', 'a'], 2).score, 2);
  assert.equal(gradePart(p, ['a'], 2).score, 0);
  assert.equal(gradePart(p, ['a', 'b', 'c'], 2).score, 0);
  assert.equal(gradePart(p, [], 2).items[0].correct, null);
});

test('numeric: each field worth an equal share, notation-agnostic', () => {
  const p = { type: 'numeric', numeric: [{ value: 0.2857142857 }, { value: 50.67 }] };
  assert.equal(gradePart(p, ['2/7', '50,7'], 2).score, 2);
  assert.equal(gradePart(p, ['0.2857', '40'], 2).score, 1);
  assert.equal(gradePart(p, ['abc', ''], 2).score, 0);
  assert.deepEqual(gradePart(p, ['abc', ''], 2).items.map((i) => i.correct), [false, null]);
});

test('open parts are not auto-graded; self-assessment kept separate', () => {
  const entries = [
    { key: 't/ex1', exercise: { points: 2, parts: [tf([true, false])] } },
    { key: 't/ex2', exercise: { points: 3, parts: [{ type: 'open' }] } },
  ];
  const g = gradeAttempt(entries, { 't/ex1': [[true, false]] }, { 't/ex2': [0.5] });
  assert.equal(g.auto, 2);
  assert.equal(g.gradable, 2);
  assert.equal(g.self, 1.5);
  assert.equal(g.selfMax, 3);
  assert.equal(g.estimated, 3.5);
  assert.equal(g.total, 5);
  const none = gradeAttempt(entries, {}, {});
  assert.equal(none.selfMissing, 1);
  assert.equal(none.estimated, 0);
});

test('scores are rounded without float noise (e.g. 24.5 / 32)', () => {
  assert.equal(roundScore(0.1 + 0.2), 0.3);
  const ex = { points: 2, parts: [tf([true, true, true, true, true])] };
  const entries = Array.from({ length: 3 }, (_, i) => ({ key: `k${i}`, exercise: ex }));
  const answers = Object.fromEntries(entries.map((e) => [e.key, [[true, true, true, false, false]]]));
  assert.equal(gradeAttempt(entries, answers).auto, 3.6);
});

test('unknown part type throws (caught by the validator before publishing)', () => {
  assert.throws(() => gradePart({ type: 'essay' }, null, 1));
});

test('numeric field: alternative accepted values (other valid conventions)', () => {
  const p = { type: 'numeric', numeric: [{ value: 15.4167, accept: [13.2143] }] };
  assert.equal(gradePart(p, ['15.42'], 1).score, 1);
  assert.equal(gradePart(p, ['13,21'], 1).score, 1);
  assert.equal(gradePart(p, ['14'], 1).score, 0);
});
