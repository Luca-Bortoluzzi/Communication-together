import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isVisible, visibleExercises, visibleTest, sectionize, KIND_LABEL } from '../assets/js/data.js';

const draft = { id: 'a', status: 'draft' };
const pub = { id: 'b', status: 'published' };

test('drafts are hidden without preview, shown with preview', () => {
  assert.equal(isVisible(draft, false), false);
  assert.equal(isVisible(draft, undefined), false);
  assert.equal(isVisible(draft, 'true'), false); // only the boolean true enables preview
  assert.equal(isVisible(draft, true), true);
  assert.equal(isVisible(pub, false), true);
  assert.equal(isVisible({ id: 'c' }, true), false); // missing status never shown
});

test('a test with only drafts disappears for students', () => {
  const t = { id: 't', exercises: [draft] };
  assert.equal(visibleTest(t, false), null);
  assert.deepEqual(visibleExercises({ exercises: [draft, pub] }, false), [pub]);
  assert.equal(visibleTest(t, true).exercises.length, 1);
});

test('practice tests never appear among past exams and are labelled AI-generated', () => {
  const tests = [
    { id: 'p', kind: 'practice' },
    { id: 'o1', kind: 'official', date: '2024-01-30' },
    { id: 's', kind: 'sample' },
    { id: 'o2', kind: 'official', date: '2025-01-28' },
  ];
  const { past, practice } = sectionize(tests);
  assert.deepEqual(past.map((t) => t.id), ['o2', 'o1', 's']);
  assert.deepEqual(practice.map((t) => t.id), ['p']);
  assert.match(KIND_LABEL.practice, /AI-generated/);
});

test('exam page sections: a notes-only exam shows only its notes', async () => {
  const { examSections } = await import('../assets/js/data.js');
  assert.deepEqual(examSections({ tests: [], notes: [{}] }), ['notes']);
  assert.deepEqual(examSections({ notes: [{}] }), ['notes']);
  assert.deepEqual(examSections({ tests: ['a'], generated_structure: [{ id: 'g' }] }),
    ['notes', 'past', 'practice', 'topics', 'generated', 'results']);
  assert.deepEqual(examSections({ tests: ['a'] }), ['notes', 'past', 'practice', 'results']);
});

test('exam page sections: "About the exam" comes first when the exam has an info text', async () => {
  const { examSections } = await import('../assets/js/data.js');
  assert.deepEqual(examSections({ tests: [], info: '## Exam' }), ['about', 'notes']);
  assert.deepEqual(examSections({ tests: ['a'], info: 'x', generated_structure: [{ id: 'g' }] }),
    ['about', 'notes', 'past', 'practice', 'topics', 'generated', 'results']);
  assert.deepEqual(examSections({ tests: [], info: '  ' }), ['notes']);
});
