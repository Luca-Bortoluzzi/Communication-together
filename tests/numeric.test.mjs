import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, isWithinTolerance, describeParse, formatNumber } from '../assets/js/numeric.js';

const ok = (s) => {
  const r = parseNumber(s);
  assert.equal(r.ok, true, `expected "${s}" to parse`);
  return r.value;
};

test('accepts dot, comma, leading dot, sign, fraction, scientific notation', () => {
  assert.equal(ok('0.45'), 0.45);
  assert.equal(ok('0,45'), 0.45);
  assert.equal(ok('.45'), 0.45);
  assert.equal(ok(',45'), 0.45);
  assert.equal(ok('-0.5'), -0.5);
  assert.equal(ok('+2'), 2);
  assert.equal(ok('3/4'), 0.75);
  assert.equal(ok(' 3 / 4 '), 0.75);
  assert.equal(ok('-1/3'), -1 / 3);
  assert.equal(ok('1.2e-3'), 0.0012);
  assert.equal(ok('1,2e-3'), 0.0012);
  assert.equal(ok('1.2E3'), 1200);
  assert.equal(ok('  7  '), 7);
  assert.equal(ok('−0.5'), -0.5); // Unicode minus
  assert.equal(ok('5.'), 5);
});

test('"1,000" is read as 1 (comma = decimal separator, documented)', () => {
  assert.equal(ok('1,000'), 1);
});

test('rejects empty and non-numeric input without throwing', () => {
  for (const s of ['', '   ', null, undefined]) assert.deepEqual(parseNumber(s), { ok: false, reason: 'empty' });
  for (const s of ['abc', '1.2.3', '1,000,000', '1.000,5', '1 000', '3//4', '1/2/3', 'e5', '--1', '1e', 'NaN', 'Infinity', '0x10'])
    assert.equal(parseNumber(s).ok, false, `"${s}" should be invalid`);
  assert.deepEqual(parseNumber('1/0'), { ok: false, reason: 'division_by_zero' });
});

test('relative tolerance 2% by default, threshold included', () => {
  assert.equal(isWithinTolerance(1.02, 1), true);
  assert.equal(isWithinTolerance(0.98, 1), true);
  assert.equal(isWithinTolerance(1.0201, 1), false);
  assert.equal(isWithinTolerance(102, 100), true);
  assert.equal(isWithinTolerance(102.01, 100), false);
});

test('negative expected values', () => {
  assert.equal(isWithinTolerance(-0.19, -0.190718), true);
  assert.equal(isWithinTolerance(0.190718, -0.190718), false);
});

test('custom rel_tol', () => {
  assert.equal(isWithinTolerance(1.04, 1, { rel_tol: 0.05 }), true);
  assert.equal(isWithinTolerance(1.04, 1, { rel_tol: 0.01 }), false);
});

test('expected 0 uses abs_tol, and a tiny default when abs_tol is absent', () => {
  assert.equal(isWithinTolerance(0.004, 0, { abs_tol: 0.005 }), true);
  assert.equal(isWithinTolerance(-0.004, 0, { abs_tol: 0.005 }), true);
  assert.equal(isWithinTolerance(0.006, 0, { abs_tol: 0.005 }), false);
  assert.equal(isWithinTolerance(0, 0), true);
  assert.equal(isWithinTolerance(0.001, 0), false);
});

test('abs_tol helps near-zero expected values', () => {
  assert.equal(isWithinTolerance(0.0011, 0.001, { abs_tol: 0.0005 }), true);
});

test('real answers typed in different notations all match the same expected value', () => {
  const expected = 0.2857142857; // 2/7
  for (const s of ['2/7', '0.2857', '0,2857', '0.29', '2.857e-1', '0,286']) {
    assert.equal(isWithinTolerance(ok(s), expected), true, s);
  }
});

test('describeParse and formatNumber', () => {
  assert.equal(describeParse(parseNumber('3/4')), 'Read as: 0.75');
  assert.equal(describeParse(parseNumber('')), '');
  assert.match(describeParse(parseNumber('abc')), /Not a number/);
  assert.equal(formatNumber(0.1 + 0.2), '0.3');
  assert.equal(formatNumber(1.2e-5), '1.2e-5');
});
