import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../assets/js/storage.js';
import {
  createAttempt, loadAttempt, findActive, saveAnswer, saveSelfAssessment, submitAttempt,
  remainingMs, isExpired, listResults, discardActive,
} from '../assets/js/attempt.js';

function fakeLocalStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _map: m,
  };
}

const entries = [
  { key: 't/ex1', exercise: { points: 2, parts: [{ type: 'true_false', statements: [{ text: 'a', answer: true }, { text: 'b', answer: false }] }] } },
  { key: 't/ex2', exercise: { points: 2, parts: [{ type: 'open' }] } },
];
const base = { examId: 'ml4n', slot: 't', title: 'T', kind: 'official', durationMin: 90, refs: [{ testId: 't', exId: 'ex1' }, { testId: 't', exId: 'ex2' }] };

test('every answer is saved; a reload (new store on same backend) finds it again', () => {
  const ls = fakeLocalStorage();
  const s1 = createStore(ls);
  const a = createAttempt(s1, base, 1_000_000);
  saveAnswer(s1, a, 't/ex1', 0, [true, null]);
  const s2 = createStore(ls); // "page reload"
  const again = findActive(s2, 'ml4n', 't');
  assert.ok(again);
  assert.equal(again.id, a.id);
  assert.deepEqual(again.answers['t/ex1'][0], [true, null]);
});

test('remaining time is computed from startedAt, not from a counter', () => {
  const a = { startedAt: 0, durationMin: 90 };
  assert.equal(remainingMs(a, 0), 90 * 60_000);
  assert.equal(remainingMs(a, 60 * 60_000), 30 * 60_000);
  assert.equal(remainingMs(a, 200 * 60_000), 0);
  assert.equal(isExpired(a, 90 * 60_000), true);
  assert.equal(isExpired(a, 90 * 60_000 - 1), false);
});

test('submission happens exactly once (timer firing twice, or two tabs)', () => {
  const ls = fakeLocalStorage();
  const s = createStore(ls);
  const a = createAttempt(s, base, 0);
  saveAnswer(s, a, 't/ex1', 0, [true, false]);
  const first = submitAttempt(s, a, entries, undefined, 'timeout', 90 * 60_000);
  assert.equal(first.already, false);
  assert.equal(first.attempt.result.auto, 2);
  const staleCopy = { ...a, submitted: false };
  const second = submitAttempt(s, staleCopy, entries, undefined, 'timeout', 90 * 60_000 + 5);
  assert.equal(second.already, true);
  assert.equal(listResults(s, 'ml4n').length, 1);
  assert.equal(findActive(s, 'ml4n', 't'), null);
});

test('answers are ignored after submission; self-assessment updates the stored result', () => {
  const s = createStore(fakeLocalStorage());
  const a = createAttempt(s, base, 0);
  const { attempt } = submitAttempt(s, a, entries, undefined, 'manual', 10);
  saveAnswer(s, attempt, 't/ex1', 0, [true, false]);
  assert.equal(loadAttempt(s, a.id).answers['t/ex1'], undefined);
  saveSelfAssessment(s, attempt, 't/ex2', 0, 1, entries);
  assert.equal(loadAttempt(s, a.id).result.self, 2);
  assert.equal(listResults(s, 'ml4n')[0].estimated, 2);
});

test('localStorage that throws does not break the attempt (memory fallback, persistent=false)', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('QuotaExceededError'); }, removeItem() { throw new Error('denied'); } };
  const s = createStore(broken);
  const a = createAttempt(s, base, 0);
  saveAnswer(s, a, 't/ex1', 0, [true, true]);
  assert.equal(s.persistent, false);
  assert.deepEqual(loadAttempt(s, a.id).answers['t/ex1'][0], [true, true]);
  const r = submitAttempt(s, a, entries, undefined, 'manual', 5);
  assert.equal(r.already, false);
  assert.equal(listResults(s, 'ml4n').length, 1);
});

test('no storage at all (null backend) still works in memory', () => {
  const s = createStore(null);
  const a = createAttempt(s, base, 0);
  assert.equal(findActive(s, 'ml4n', 't').id, a.id);
  assert.equal(s.persistent, false);
});

test('preview attempts are kept apart from student attempts', () => {
  const s = createStore(fakeLocalStorage());
  createAttempt(s, { ...base, preview: true }, 0);
  assert.equal(findActive(s, 'ml4n', 't', false), null);
  assert.ok(findActive(s, 'ml4n', 't', true));
  discardActive(s, 'ml4n', 't', true);
  assert.equal(findActive(s, 'ml4n', 't', true), null);
});
