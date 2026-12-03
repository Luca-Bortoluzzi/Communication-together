// Reading and checking numeric answers. Pure module: no DOM, usable from Node tests.
//
// Accepted input:
//   0.45   0,45   .45   -0.5   +2   3/4   1.2e-3   1,2e-3   1.2E3   −0.5 (Unicode minus)
//   surrounding spaces, and spaces around "/" in a fraction.
//
// Decision on "1,000": a comma is ALWAYS a decimal separator, so "1,000" is read as 1
// (never one thousand). Thousands separators are not supported: "1.000,5", "1,000,000"
// and "1 000" are rejected as invalid instead of being guessed. The UI shows the value
// it read ("Read as: 1") next to the field, so the student can spot a misreading.

export const DEFAULT_REL_TOL = 0.02;
// Used only when the expected value is exactly 0 and the part gives no abs_tol.
// tools/validate.mjs reports such parts, because an explicit abs_tol is expected.
export const DEFAULT_ZERO_ABS_TOL = 1e-9;

const NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function parseDecimal(raw) {
  const s = raw.trim();
  const commas = (s.match(/,/g) || []).length;
  if (commas > 1) return null;
  if (commas === 1 && s.includes('.')) return null;
  const normalized = s.replace(',', '.');
  if (!NUMBER_RE.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/**
 * Parse a student's numeric answer.
 * @param {unknown} input
 * @returns {{ok: true, value: number} | {ok: false, reason: 'empty' | 'invalid' | 'division_by_zero'}}
 */
export function parseNumber(input) {
  if (input === null || input === undefined) return { ok: false, reason: 'empty' };
  const s = String(input).trim().replace(/−/g, '-');
  if (s === '') return { ok: false, reason: 'empty' };

  const slash = s.indexOf('/');
  if (slash !== -1) {
    if (s.indexOf('/', slash + 1) !== -1) return { ok: false, reason: 'invalid' };
    const num = parseDecimal(s.slice(0, slash));
    const den = parseDecimal(s.slice(slash + 1));
    if (num === null || den === null) return { ok: false, reason: 'invalid' };
    if (den === 0) return { ok: false, reason: 'division_by_zero' };
    return { ok: true, value: num / den };
  }

  const value = parseDecimal(s);
  return value === null ? { ok: false, reason: 'invalid' } : { ok: true, value };
}

/**
 * True when `value` is close enough to `expected`.
 * - abs_tol (if given) accepts |value - expected| <= abs_tol;
 * - otherwise the relative gap must be <= rel_tol (default 2%), threshold included;
 * - expected === 0 without abs_tol falls back to DEFAULT_ZERO_ABS_TOL.
 */
export function isWithinTolerance(value, expected, { rel_tol, abs_tol } = {}) {
  if (!Number.isFinite(value) || !Number.isFinite(expected)) return false;
  const rel = rel_tol ?? DEFAULT_REL_TOL;
  const diff = Math.abs(value - expected);
  // Absorbs floating-point noise so that a value exactly on the threshold counts as correct.
  const eps = 1e-12 * Math.max(1, Math.abs(expected));
  if (abs_tol !== null && abs_tol !== undefined && diff <= abs_tol + eps) return true;
  if (expected === 0) {
    return (abs_tol === null || abs_tol === undefined) && diff <= DEFAULT_ZERO_ABS_TOL;
  }
  return diff <= rel * Math.abs(expected) + eps;
}

/** Short human description of a parse result, for the hint under the input. */
export function describeParse(result) {
  if (result.ok) return `Read as: ${formatNumber(result.value)}`;
  if (result.reason === 'empty') return '';
  if (result.reason === 'division_by_zero') return 'Division by zero';
  return 'Not a number: use e.g. 0.45, 0,45, 3/4 or 1.2e-3';
}

/** Format a number for display without float noise (max 6 significant digits). */
export function formatNumber(value) {
  if (!Number.isFinite(value)) return String(value);
  if (value !== 0 && (Math.abs(value) < 1e-4 || Math.abs(value) >= 1e7)) {
    return value.toExponential(4).replace(/\.?0+e/, 'e');
  }
  return String(Number(value.toPrecision(6)));
}
