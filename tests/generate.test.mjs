import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateExam, seededRandom } from '../assets/js/generate.js';

const tfEx = (id, status = 'published') => ({ id, status, points: 2, topics: ['tf'], parts: [{ type: 'true_false', statements: [{ text: 'x', answer: true }] }] });
const topicEx = (id, topic, status = 'published') => ({ id, status, points: 3, topics: [topic], parts: [{ type: 'open' }] });

const exam = {
  generated_structure: [
    { id: 'tf', label: 'True / False', count: 4, part_type: 'true_false' },
    { id: 'np', label: 'NumPy', count: 1, topics: ['numpy'] },
    { id: 'pd', label: 'pandas', count: 1, topics: ['pandas'] },
  ],
};

test('structure respected, no repeats, empty groups skipped and reported', () => {
  const tests = [
    { id: 'o1', kind: 'official', exercises: [tfEx('e1'), tfEx('e2'), tfEx('e3'), topicEx('e4', 'numpy')] },
    { id: 'o2', kind: 'official', exercises: [tfEx('e1'), tfEx('e2'), topicEx('e3', 'numpy', 'draft')] },
  ];
  for (let seed = 1; seed < 30; seed++) {
    const g = generateExam(exam, tests, { seed });
    const keys = g.refs.map((r) => `${r.testId}/${r.exId}`);
    assert.equal(new Set(keys).size, keys.length, 'no repeated exercise');
    assert.equal(g.refs.filter((r) => r.group === 'tf').length, 4);
    assert.equal(g.refs.filter((r) => r.group === 'np').length, 1);
    assert.ok(!keys.includes('o2/e3'), 'draft never picked');
    assert.deepEqual(g.skipped.map((s) => s.group), ['pd']);
  }
});

test('practice tests only when requested', () => {
  const tests = [{ id: 'p', kind: 'practice', exercises: [topicEx('x', 'pandas')] }];
  assert.equal(generateExam(exam, tests, { seed: 3 }).refs.length, 0);
  assert.equal(generateExam(exam, tests, { seed: 3, includePractice: true }).refs.length, 1);
});

test('drafts available only in preview', () => {
  const tests = [{ id: 'o', kind: 'official', exercises: [topicEx('x', 'numpy', 'draft')] }];
  assert.equal(generateExam(exam, tests, { seed: 1 }).refs.length, 0);
  assert.equal(generateExam(exam, tests, { seed: 1, preview: true }).refs.length, 1);
});

test('an exercise matched by the TF group is not reused by topic groups', () => {
  const both = { ...tfEx('t'), topics: ['numpy'] };
  const g = generateExam(exam, [{ id: 'o', kind: 'official', exercises: [both] }], { seed: 2 });
  assert.equal(g.refs.length, 1);
  assert.equal(g.refs[0].group, 'tf');
});

test('seeded RNG is deterministic', () => {
  const a = seededRandom(42), b = seededRandom(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('groups match the primary topic only (topics[0])', () => {
  const nn = { ...topicEx('nn', 'neural-networks'), topics: ['neural-networks', 'gradient-descent'] };
  const ex2 = { generated_structure: [
    { id: 'data', label: 'Data', topics: ['gradient-descent'] },
    { id: 'nn', label: 'NN', topics: ['neural-networks'] },
  ] };
  const g = generateExam(ex2, [{ id: 'o', kind: 'official', exercises: [nn] }], { seed: 1 });
  assert.deepEqual(g.refs.map((r) => r.group), ['nn']);
  assert.deepEqual(g.skipped.map((s) => s.group), ['data']);
});
