// Grading of parts, exercises and whole attempts. Pure module: no DOM, usable from Node tests.
//
// Answer shapes (as stored in an attempt):
//   true_false -> array of true | false | null, one per statement
//   choice     -> array of option ids (order irrelevant)
//   numeric    -> array of raw strings typed by the student, one per field
//   open       -> free text (never graded automatically)
// Self-assessment of an open part: 1 (fully right), 0.5 (partly), 0 (wrong), null (not given).

import { parseNumber, isWithinTolerance } from './numeric.js';

export const DEFAULT_TF_GRADING = Object.freeze({ mode: 'equal_split', wrong_penalty: 0 });
export const SELF_ASSESS_VALUES = Object.freeze([1, 0.5, 0]);

/** Round to 2 decimals without float noise (0.1 + 0.2 -> 0.3). */
export function roundScore(x) {
  return Math.round((x + Number.EPSILON) * 100) / 100;
}

/**
 * Points of every part of an exercise.
 * Parts with explicit `points` keep them; the rest of the exercise points is split
 * equally among the parts without `points`.
 * @returns {number[]}
 */
export function partPoints(exercise) {
  const parts = exercise.parts || [];
  const explicit = parts.reduce((s, p) => s + (typeof p.points === 'number' ? p.points : 0), 0);
  const implicit = parts.filter((p) => typeof p.points !== 'number').length;
  const share = implicit > 0 ? Math.max(0, (exercise.points || 0) - explicit) / implicit : 0;
  return parts.map((p) => (typeof p.points === 'number' ? p.points : share));
}

function sameSet(a, b) {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size !== sb.size) return false;
  for (const x of sa) if (!sb.has(x)) return false;
  return true;
}

/**
 * Grade one part.
 * @returns {{gradable: boolean, max: number, score: number, items: Array<{correct: boolean|null}>}}
 *   For open parts: gradable=false, score=0 (the self-assessment is handled separately).
 *   `items` gives per-statement / per-field correctness (null = not answered).
 */
export function gradePart(part, answer, points, tfGrading = DEFAULT_TF_GRADING) {
  switch (part.type) {
    case 'true_false': {
      const statements = part.statements || [];
      const given = Array.isArray(answer) ? answer : [];
      const items = statements.map((st, i) => {
        const a = given[i];
        if (a !== true && a !== false) return { correct: null };
        return { correct: a === st.answer };
      });
      const rule = { ...DEFAULT_TF_GRADING, ...(tfGrading || {}) };
      let score;
      if (statements.length === 0) score = 0;
      else if (rule.mode === 'all_or_nothing') {
        score = items.every((it) => it.correct === true) ? points : 0;
      } else {
        const each = points / statements.length;
        const right = items.filter((it) => it.correct === true).length;
        const wrong = items.filter((it) => it.correct === false).length;
        score = Math.max(0, right * each - wrong * each * (rule.wrong_penalty || 0));
      }
      return { gradable: true, max: points, score: roundScore(score), items };
    }
    case 'choice': {
      const given = Array.isArray(answer) ? answer : [];
      if (given.length === 0) return { gradable: true, max: points, score: 0, items: [{ correct: null }] };
      const correct = sameSet(given, part.correct || []);
      return { gradable: true, max: points, score: correct ? points : 0, items: [{ correct }] };
    }
    case 'numeric': {
      const fields = part.numeric || [];
      const given = Array.isArray(answer) ? answer : [];
      const each = fields.length ? points / fields.length : 0;
      const items = fields.map((f, i) => {
        const parsed = parseNumber(given[i]);
        if (!parsed.ok) return { correct: parsed.reason === 'empty' ? null : false };
        // `accept`: other values that are also right (another valid convention, e.g. variance
        // with 1/n instead of 1/(n-1), or an eigenvector with the opposite sign).
        const targets = [f.value, ...(Array.isArray(f.accept) ? f.accept : [])];
        return { correct: targets.some((t) => isWithinTolerance(parsed.value, t, f)) };
      });
      const score = items.filter((it) => it.correct === true).length * each;
      return { gradable: true, max: points, score: roundScore(score), items };
    }
    case 'open':
      return { gradable: false, max: points, score: 0, items: [] };
    default:
      throw new Error(`Unknown part type: ${part.type}`);
  }
}

/**
 * Grade a list of exercises.
 * @param {Array<{key: string, exercise: object}>} entries
 * @param {Record<string, Array>} answers         answers[key][partIndex]
 * @param {Record<string, Array>} selfAssessment  selfAssessment[key][partIndex] in {1, 0.5, 0, null}
 * @param {object} [tfGrading]                    exam.json grading.true_false
 */
export function gradeAttempt(entries, answers = {}, selfAssessment = {}, tfGrading = DEFAULT_TF_GRADING) {
  let auto = 0;
  let gradable = 0;
  let self = 0;
  let selfMax = 0;
  let selfMissing = 0;
  const exercises = entries.map(({ key, exercise }) => {
    const pts = partPoints(exercise);
    const parts = (exercise.parts || []).map((part, i) => {
      const r = gradePart(part, answers[key]?.[i], pts[i], tfGrading);
      if (r.gradable) {
        auto += r.score;
        gradable += r.max;
      } else {
        const sa = selfAssessment[key]?.[i];
        selfMax += r.max;
        if (SELF_ASSESS_VALUES.includes(sa)) {
          r.self = roundScore(sa * r.max);
          self += r.self;
        } else {
          r.self = null;
          selfMissing += 1;
        }
      }
      return r;
    });
    return { key, parts };
  });
  return {
    exercises,
    auto: roundScore(auto),
    gradable: roundScore(gradable),
    self: roundScore(self),
    selfMax: roundScore(selfMax),
    selfMissing,
    estimated: roundScore(auto + self),
    total: roundScore(gradable + selfMax),
  };
}

/** "24.5" style formatting of a score (max 2 decimals, no trailing zeros). */
export function formatScore(x) {
  return String(roundScore(x));
}
