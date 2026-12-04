// Loading content JSON and deciding what is visible. Visibility rules are pure (no fetch, no DOM)
// so they are unit tested: drafts are NEVER shown without preview mode.

export function isVisible(exercise, preview) {
  return exercise.status === 'published' || (preview === true && exercise.status === 'draft');
}

/** Exercises of a test that the current viewer may see. */
export function visibleExercises(test, preview) {
  return (test.exercises || []).filter((ex) => isVisible(ex, preview));
}

/** A copy of the test containing only visible exercises (or null if none is visible). */
export function visibleTest(test, preview) {
  const exercises = visibleExercises(test, preview);
  if (exercises.length === 0) return null;
  return { ...test, exercises };
}

/**
 * Split tests into the exam page sections.
 * Past exams = official (newest first) + sample. Practice = kind "practice" only:
 * a practice test never appears among past exams.
 */
export function sectionize(tests) {
  const official = tests
    .filter((t) => t.kind === 'official')
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const sample = tests.filter((t) => t.kind === 'sample');
  const practice = tests.filter((t) => t.kind === 'practice');
  return { past: [...official, ...sample], practice };
}

/**
 * Sections of the exam page, in order. "About the exam" when exam.info is set; notes are
 * always shown; an exam without tests has nothing to practise, so the test sections are hidden.
 */
export function examSections(exam) {
  const about = typeof exam.info === 'string' && exam.info.trim() !== '' ? ['about'] : [];
  const hasTests = Array.isArray(exam.tests) && exam.tests.length > 0;
  if (!hasTests) return [...about, 'notes'];
  const hasGenerated = Array.isArray(exam.generated_structure) && exam.generated_structure.length > 0;
  // Topic practice needs the real exam size, which comes from generated_structure.
  return [...about, 'notes', 'past', 'practice', ...(hasGenerated ? ['topics', 'generated'] : []), 'results'];
}

/** Practice tests with a `focus` (topic simulations) are listed apart from full simulations. */
export function splitPractice(practice) {
  const focused = (t) => Array.isArray(t.focus) && t.focus.length > 0;
  return { full: practice.filter((t) => !focused(t)), focused: practice.filter(focused) };
}

/**
 * Attempt slot of a topic practice. The colon can never appear in a test id ([a-z0-9-]), so a
 * topic practice never shares its slot with a test (e.g. the test "topic-compression").
 */
export function drillSlot(topicId) {
  return `drill:${topicId}`;
}

/** Where "try again" leads from a result, decided by the attempt kind (never by the slot's spelling). */
export function retryHref(examId, attempt) {
  if (attempt.kind === 'generated') return `#/exam/${examId}/generated`;
  if (attempt.kind === 'topic') return `#/exam/${examId}/topic/${attempt.meta?.topic ?? String(attempt.slot).replace(/^drill:/, '')}`;
  return `#/exam/${examId}/test/${attempt.slot}`;
}

export const KIND_LABEL = Object.freeze({
  official: 'Official exam',
  sample: 'Sample',
  practice: 'AI-generated',
  generated: 'Generated',
  topic: 'Topic practice',
});

/** Unique key of an exercise across the whole exam. */
export function exKey(testId, exId) {
  return `${testId}/${exId}`;
}

export function hasDraft(test) {
  return (test.exercises || []).some((ex) => ex.status === 'draft');
}

// ---------- fetching (browser) ----------

const cache = new Map();

async function getJSON(url) {
  if (cache.has(url)) return cache.get(url);
  const p = fetch(url, { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  });
  cache.set(url, p);
  p.catch(() => cache.delete(url));
  return p;
}

const SAFE_ID = /^[a-z0-9][a-z0-9-]*$/;

export function assertSafeId(id) {
  if (!SAFE_ID.test(id)) throw new Error(`Invalid id: ${id}`);
  return id;
}

export function loadExams() {
  return getJSON('content/exams.json');
}

export function loadExam(examId) {
  return getJSON(`content/${assertSafeId(examId)}/exam.json`);
}

export function loadTest(examId, testId) {
  return getJSON(`content/${assertSafeId(examId)}/tests/${assertSafeId(testId)}.json`);
}

export async function loadAllTests(examId) {
  const exam = await loadExam(examId);
  // One unreadable test file must not break the whole exam page: skip it (the validator reports it).
  const tests = await Promise.all((exam.tests || []).map((id) => loadTest(examId, id).catch(() => null)));
  return tests.filter(Boolean);
}
