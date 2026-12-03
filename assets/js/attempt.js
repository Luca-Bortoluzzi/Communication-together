// Attempt lifecycle: create, resume, save answers, timer, single submission, results history.
// Pure module: works on a store from storage.js and an injected clock, so it runs in Node tests.
//
// Keys (under the ct:v1: prefix):
//   attempt:<attemptId>           the attempt (answers, start time, submitted flag, result)
//   active:<examId>:<slot>        id of the running attempt for a test / the generated exam
//   results                       list of result summaries, newest first

import { gradeAttempt } from './grading.js';

export const RESULTS_KEY = 'results';
export const MAX_RESULTS = 200;

export function newId(now = Date.now(), rand = Math.random) {
  return `${now.toString(36)}-${Math.floor(rand() * 1e9).toString(36)}`;
}

/**
 * @param {object} p
 * @param {string} p.examId
 * @param {string} p.slot        test id, or "generated"
 * @param {string} p.title
 * @param {string} p.kind        official | sample | practice | generated
 * @param {number} p.durationMin
 * @param {Array<{testId: string, exId: string}>} p.refs  exercises, in display order
 * @param {boolean} [p.preview]
 */
export function createAttempt(store, p, now = Date.now(), rand = Math.random) {
  const attempt = {
    id: newId(now, rand),
    examId: p.examId,
    slot: p.slot,
    title: p.title,
    kind: p.kind,
    durationMin: p.durationMin,
    refs: p.refs,
    preview: Boolean(p.preview),
    meta: p.meta || {},
    startedAt: now,
    answers: {},
    selfAssessment: {},
    submitted: false,
    submittedAt: null,
    result: null,
  };
  store.setJSON(`attempt:${attempt.id}`, attempt);
  store.setJSON(activeKey(p.examId, p.slot, attempt.preview), attempt.id);
  return attempt;
}

export function activeKey(examId, slot, preview = false) {
  return `active:${examId}:${slot}${preview ? ':preview' : ''}`;
}

export function loadAttempt(store, id) {
  return store.getJSON(`attempt:${id}`, null);
}

/** The running (not submitted) attempt for this slot, or null. */
export function findActive(store, examId, slot, preview = false) {
  const id = store.getJSON(activeKey(examId, slot, preview), null);
  if (!id) return null;
  const a = loadAttempt(store, id);
  if (!a || a.submitted) return null;
  return a;
}

export function discardActive(store, examId, slot, preview = false) {
  const id = store.getJSON(activeKey(examId, slot, preview), null);
  if (id) {
    const a = loadAttempt(store, id);
    if (a && !a.submitted) store.remove(`attempt:${id}`);
  }
  store.remove(activeKey(examId, slot, preview));
}

/** Milliseconds left, computed from the start time (never from an in-memory counter). */
export function remainingMs(attempt, now = Date.now()) {
  return Math.max(0, attempt.startedAt + attempt.durationMin * 60_000 - now);
}

export function isExpired(attempt, now = Date.now()) {
  return remainingMs(attempt, now) <= 0;
}

/** Save one answer immediately. Ignored once submitted. Returns the updated attempt. */
export function saveAnswer(store, attempt, key, partIndex, value) {
  if (attempt.submitted) return attempt;
  const row = attempt.answers[key] ? [...attempt.answers[key]] : [];
  row[partIndex] = value;
  attempt.answers = { ...attempt.answers, [key]: row };
  store.setJSON(`attempt:${attempt.id}`, attempt);
  return attempt;
}

/** Self-assessment of an open part (1, 0.5, 0 or null). Allowed after submission too. */
export function saveSelfAssessment(store, attempt, key, partIndex, value, entries, tfGrading) {
  const row = attempt.selfAssessment[key] ? [...attempt.selfAssessment[key]] : [];
  row[partIndex] = value;
  attempt.selfAssessment = { ...attempt.selfAssessment, [key]: row };
  if (attempt.submitted && entries) {
    attempt.result = summarize(gradeAttempt(entries, attempt.answers, attempt.selfAssessment, tfGrading));
    updateResultSummary(store, attempt);
  }
  store.setJSON(`attempt:${attempt.id}`, attempt);
  return attempt;
}

function summarize(g) {
  const { auto, gradable, self, selfMax, selfMissing, estimated, total } = g;
  return { auto, gradable, self, selfMax, selfMissing, estimated, total };
}

/**
 * Submit exactly once. Re-reads the stored copy first, so two tabs (or the timer firing
 * twice) cannot submit twice. Returns {attempt, already: boolean}.
 * @param {'manual' | 'timeout'} reason
 */
export function submitAttempt(store, attempt, entries, tfGrading, reason = 'manual', now = Date.now()) {
  const stored = loadAttempt(store, attempt.id);
  if ((stored && stored.submitted) || attempt.submitted) {
    return { attempt: stored && stored.submitted ? stored : attempt, already: true };
  }
  // Keep the freshest answers (the stored copy can be newer if another tab saved).
  const base = stored || attempt;
  base.submitted = true;
  base.submittedAt = now;
  base.submitReason = reason;
  base.result = summarize(gradeAttempt(entries, base.answers, base.selfAssessment, tfGrading));
  store.setJSON(`attempt:${base.id}`, base);
  store.remove(activeKey(base.examId, base.slot, base.preview));
  const results = store.getJSON(RESULTS_KEY, []);
  results.unshift(resultRow(base));
  store.setJSON(RESULTS_KEY, results.slice(0, MAX_RESULTS));
  return { attempt: base, already: false };
}

function resultRow(a) {
  return {
    attemptId: a.id,
    examId: a.examId,
    slot: a.slot,
    title: a.title,
    kind: a.kind,
    preview: a.preview,
    startedAt: a.startedAt,
    submittedAt: a.submittedAt,
    submitReason: a.submitReason,
    ...a.result,
  };
}

function updateResultSummary(store, attempt) {
  const results = store.getJSON(RESULTS_KEY, []);
  const i = results.findIndex((r) => r.attemptId === attempt.id);
  if (i !== -1) {
    results[i] = resultRow(attempt);
    store.setJSON(RESULTS_KEY, results);
  }
}

export function listResults(store, examId) {
  return store.getJSON(RESULTS_KEY, []).filter((r) => r.examId === examId);
}

export function deleteResult(store, attemptId) {
  const results = store.getJSON(RESULTS_KEY, []).filter((r) => r.attemptId !== attemptId);
  store.setJSON(RESULTS_KEY, results);
  store.remove(`attempt:${attemptId}`);
}
