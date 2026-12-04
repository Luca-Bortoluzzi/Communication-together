// Generated exam: picks one exercise per group of exam.json `generated_structure`.
// Pure module with a seedable RNG, so tests are deterministic.
//
// Group shapes:
//   { "id": "tf", "label": "True / False", "count": 4, "part_type": "true_false" }
//     -> exercises whose parts are ALL of that type
//   { "id": "numpy", "label": "NumPy", "count": 1, "topics": ["numpy"] }
//     -> exercises whose PRIMARY topic (topics[0]) is in the list, and not matching a part_type group.
//        Secondary topics are informative only, so each exercise belongs to exactly one group.

import { isVisible, exKey } from './data.js';

/** mulberry32: small, fast, seedable PRNG returning floats in [0, 1). */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isPureType(ex, type) {
  return (ex.parts || []).length > 0 && ex.parts.every((p) => p.type === type);
}

function matches(group, ex, allGroups) {
  if (group.part_type) return isPureType(ex, group.part_type);
  // An exercise that belongs to a part_type group (e.g. pure true/false) is not used for topic groups.
  if (allGroups.some((g) => g.part_type && isPureType(ex, g.part_type))) return false;
  return (group.topics || []).includes((ex.topics || [])[0]);
}

/**
 * @param {object} exam   exam.json
 * @param {object[]} tests  all test files of the exam
 * @param {object} opts
 * @param {boolean} [opts.includePractice=false]  also draw from practice tests
 * @param {boolean} [opts.preview=false]          drafts allowed (admin preview only)
 * @param {number}  [opts.seed]
 * @returns {{refs: Array<{testId, exId, group}>, skipped: Array<{group, label, wanted, found}>, points: number}}
 */
export function generateExam(exam, tests, opts = {}) {
  const rand = seededRandom(opts.seed ?? Date.now());
  const groups = exam.generated_structure || [];
  const pool = [];
  for (const t of tests) {
    if (t.kind === 'practice' && !opts.includePractice) continue;
    for (const ex of t.exercises || []) {
      if (isVisible(ex, Boolean(opts.preview))) pool.push({ test: t, ex, key: exKey(t.id, ex.id) });
    }
  }
  const used = new Set();
  const refs = [];
  const skipped = [];
  let points = 0;
  for (const g of groups) {
    const wanted = g.count ?? 1;
    const candidates = pool.filter((c) => !used.has(c.key) && matches(g, c.ex, groups));
    // Fisher–Yates on a copy
    const shuffled = [...candidates];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const picked = shuffled.slice(0, wanted);
    for (const c of picked) {
      used.add(c.key);
      refs.push({ testId: c.test.id, exId: c.ex.id, group: g.id });
      points += c.ex.points || 0;
    }
    if (picked.length < wanted) {
      skipped.push({ group: g.id, label: g.label, wanted, found: picked.length });
    }
  }
  return { refs, skipped, points };
}

// ---------- topic practice ----------

function topicPool(tests, topicId, preview) {
  const pool = [];
  for (const t of tests) {
    for (const ex of t.exercises || []) {
      if (isVisible(ex, Boolean(preview)) && (ex.topics || []).includes(topicId)) pool.push({ test: t, ex });
    }
  }
  return pool;
}

/** Every exam topic with the number of visible exercises tagged with it (any position). */
export function topicCounts(exam, tests, preview = false) {
  return (exam.topics || []).map((t) => ({ id: t.id, label: t.label, count: topicPool(tests, t.id, preview).length }));
}

/**
 * A practice exam on one topic: exercises tagged with the topic (primary or secondary) from every
 * test kind, without repeats, as many as the real exam has (sum of the generated_structure counts),
 * or all of them if fewer. Time follows the real exam pace: duration_min * points / total_points.
 * @returns {{refs: Array<{testId, exId}>, available: number, points: number, durationMin: number}}
 */
export function topicDrill(exam, tests, topicId, opts = {}) {
  const rand = seededRandom(opts.seed ?? Date.now());
  const pool = topicPool(tests, topicId, opts.preview);
  const size = (exam.generated_structure || []).reduce((s, g) => s + (g.count ?? 1), 0) || 10;
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const picked = shuffled.slice(0, size);
  const points = picked.reduce((s, c) => s + (c.ex.points || 0), 0);
  const duration = exam.duration_min > 0 ? exam.duration_min : 0;
  // Same minutes per point as the real exam; without total_points, same minutes per question.
  const minutes = exam.total_points > 0 ? (points * duration) / exam.total_points : (picked.length * duration) / size;
  return {
    refs: picked.map((c) => ({ testId: c.test.id, exId: c.ex.id })),
    available: pool.length,
    size,
    points,
    durationMin: Math.max(5, Math.round(minutes)),
  };
}
