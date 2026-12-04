#!/usr/bin/env node
// Content validator for Communication-together.
//   node tools/validate.mjs            validate everything under content/
//   node tools/validate.mjs --strict   warnings also make the exit code non-zero
// The check functions are pure and exported, so tests/validate.test.mjs covers each error.

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PART_TYPES = ['true_false', 'choice', 'numeric', 'open'];
export const KINDS = ['official', 'sample', 'practice'];
export const STATUSES = ['draft', 'published'];
export const AUTHORS = ['ai', 'admin'];
export const TF_MODES = ['equal_split', 'all_or_nothing'];
const SAFE_ID = /^[a-z0-9][a-z0-9-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string';
const nonEmpty = (x) => isStr(x) && x.trim() !== '';
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

/** Safe relative path inside a sub-folder: no "..", no absolute path, no scheme. */
export function isSafeRelPath(p, folder) {
  if (!nonEmpty(p)) return false;
  if (p.includes('\\') || p.startsWith('/') || /^[a-z]+:/i.test(p)) return false;
  const parts = p.split('/');
  if (parts.some((s) => s === '..' || s === '.' || s === '')) return false;
  return parts[0] === folder && parts.length >= 2;
}

function makeReport() {
  const errors = [];
  const warnings = [];
  return {
    errors,
    warnings,
    error: (where, msg) => errors.push(`${where}: ${msg}`),
    warn: (where, msg) => warnings.push(`${where}: ${msg}`),
  };
}

/**
 * @param {object} ex
 * @param {object} ctx {where, topics: Set<string>, fileExists: (relPath) => boolean, report}
 */
export function validateExercise(ex, ctx) {
  const { report: r, where } = ctx;
  if (!isObj(ex)) return r.error(where, 'exercise must be an object');
  if (!nonEmpty(ex.id) || !SAFE_ID.test(ex.id)) r.error(where, `invalid or missing id "${ex.id}" (lowercase letters, digits, "-")`);
  if (!STATUSES.includes(ex.status)) r.error(where, `status must be one of ${STATUSES.join(', ')}`);
  if (!Array.isArray(ex.topics) || ex.topics.length === 0) r.error(where, 'topics must be a non-empty array');
  else for (const t of ex.topics) if (!ctx.topics.has(t)) r.error(where, `unknown topic "${t}" (declare it in exam.json topics)`);
  if (!isNum(ex.points) || ex.points <= 0) r.error(where, 'points must be a positive number');
  if (!isStr(ex.text)) r.error(where, 'text must be a string (markdown)');
  if (!nonEmpty(ex.source)) r.error(where, 'source is required (e.g. "ML4N Exam 28/01/2025, Exercise 7")');
  if (!AUTHORS.includes(ex.solution_author)) r.error(where, `solution_author must be one of ${AUTHORS.join(', ')}`);
  if (ex.admin_notes !== undefined && !isStr(ex.admin_notes)) r.error(where, 'admin_notes must be a string');
  if (ex.images !== undefined) {
    if (!Array.isArray(ex.images)) r.error(where, 'images must be an array');
    else
      ex.images.forEach((img, i) => {
        const w = `${where} image ${i + 1}`;
        if (!isObj(img)) return r.error(w, 'must be an object {src, alt}');
        if (!isSafeRelPath(img.src, 'img')) return r.error(w, `src "${img.src}" must be a relative path under img/`);
        if (!nonEmpty(img.alt)) r.error(w, 'alt text is required');
        if (ctx.fileExists && !ctx.fileExists(img.src)) r.error(w, `file not found: ${img.src}`);
      });
  }
  if (!Array.isArray(ex.parts) || ex.parts.length === 0) return r.error(where, 'parts must be a non-empty array');

  let explicit = 0;
  let implicitCount = 0;
  ex.parts.forEach((p, i) => {
    const w = `${where} part ${p && p.label ? p.label : i + 1}`;
    if (!isObj(p)) return r.error(w, 'part must be an object');
    if (!PART_TYPES.includes(p.type)) return r.error(w, `unknown part type "${p.type}" (allowed: ${PART_TYPES.join(', ')})`);
    if (p.text !== undefined && !isStr(p.text)) r.error(w, 'text must be a string');
    if (p.points !== undefined) {
      if (!isNum(p.points) || p.points < 0) r.error(w, 'points must be a non-negative number');
      else explicit += p.points;
    } else implicitCount++;
    if (!nonEmpty(p.solution)) {
      if (ex.status === 'published') r.error(w, 'solution is required for a published exercise');
      else r.warn(w, 'solution is missing');
    }
    validatePartBody(p, w, r);
  });
  if (isNum(ex.points)) {
    if (explicit > ex.points + 1e-9) r.error(where, `part points (${explicit}) exceed exercise points (${ex.points})`);
    else if (implicitCount === 0 && Math.abs(explicit - ex.points) > 1e-9)
      r.warn(where, `part points (${explicit}) do not add up to exercise points (${ex.points})`);
  }
}

function validatePartBody(p, w, r) {
  switch (p.type) {
    case 'true_false':
      if (!Array.isArray(p.statements) || p.statements.length === 0) return r.error(w, 'statements must be a non-empty array');
      p.statements.forEach((s, i) => {
        if (!isObj(s) || !nonEmpty(s.text)) r.error(w, `statement ${i + 1}: text is required`);
        if (!isObj(s) || typeof s.answer !== 'boolean') r.error(w, `statement ${i + 1}: answer must be true or false (boolean)`);
        if (isObj(s) && s.explanation !== undefined && !isStr(s.explanation)) r.error(w, `statement ${i + 1}: explanation must be a string`);
      });
      break;
    case 'choice': {
      if (!Array.isArray(p.options) || p.options.length < 2) return r.error(w, 'options must have at least 2 entries');
      const ids = new Set();
      p.options.forEach((o, i) => {
        if (!isObj(o) || !nonEmpty(o.id)) return r.error(w, `option ${i + 1}: id is required`);
        if (ids.has(o.id)) r.error(w, `duplicate option id "${o.id}"`);
        ids.add(o.id);
        if (!isStr(o.text)) r.error(w, `option ${o.id}: text is required`);
      });
      if (typeof p.multiple !== 'boolean') r.error(w, 'multiple must be true or false');
      if (!Array.isArray(p.correct) || p.correct.length === 0) return r.error(w, 'correct must be a non-empty array of option ids');
      for (const c of p.correct) if (!ids.has(c)) r.error(w, `correct id "${c}" is not among the options`);
      if (new Set(p.correct).size !== p.correct.length) r.error(w, 'correct contains duplicates');
      if (p.multiple === false && p.correct.length !== 1) r.error(w, 'single-choice part (multiple: false) needs exactly one correct id');
      break;
    }
    case 'numeric':
      if (!Array.isArray(p.numeric) || p.numeric.length === 0) return r.error(w, 'numeric must be a non-empty array of fields');
      p.numeric.forEach((f, i) => {
        const fw = `${w} field ${f && f.label ? f.label : i + 1}`;
        if (!isObj(f)) return r.error(fw, 'field must be an object');
        if (!isNum(f.value)) r.error(fw, 'value must be a finite number');
        if (f.accept !== undefined && !(Array.isArray(f.accept) && f.accept.every(isNum)))
          r.error(fw, 'accept must be an array of finite numbers (alternative correct values)');
        if (f.unit !== undefined && !isStr(f.unit)) r.error(fw, 'unit must be a string');
        for (const k of ['rel_tol', 'abs_tol'])
          if (f[k] !== undefined && (!isNum(f[k]) || f[k] < 0)) r.error(fw, `${k} must be a non-negative number`);
        if (isNum(f.value) && f.value === 0 && f.abs_tol === undefined) r.error(fw, 'expected value 0 needs an explicit abs_tol');
        else if (isNum(f.value) && Math.abs(f.value) < 1e-3 && f.abs_tol === undefined)
          r.warn(fw, 'expected value close to zero: consider an abs_tol');
      });
      break;
    case 'open':
      break;
  }
}

/** @param {object} ctx {where, expectedId, topics, fileExists, report} */
export function validateTest(test, ctx) {
  const { report: r, where } = ctx;
  if (!isObj(test)) return r.error(where, 'test file must contain an object');
  if (test.id !== ctx.expectedId) r.error(where, `id "${test.id}" must match the file name "${ctx.expectedId}"`);
  if (!KINDS.includes(test.kind)) r.error(where, `kind must be one of ${KINDS.join(', ')}`);
  if (!nonEmpty(test.title)) r.error(where, 'title is required');
  if (test.kind === 'official' && !(isStr(test.date) && DATE.test(test.date))) r.error(where, 'official tests need a date (YYYY-MM-DD)');
  if (test.date !== undefined && !(isStr(test.date) && DATE.test(test.date))) r.error(where, 'date must be YYYY-MM-DD');
  if (!isNum(test.duration_min) || test.duration_min <= 0) r.error(where, 'duration_min must be a positive number');
  if (test.id === 'generated') r.error(where, 'the test id "generated" is reserved (attempt slot of the generated exam)');
  if (test.focus !== undefined) {
    if (!Array.isArray(test.focus) || test.focus.length === 0) r.error(where, 'focus must be a non-empty array of topic ids');
    else {
      const seen = new Set();
      for (const t of test.focus) {
        if (!ctx.topics.has(t)) r.error(where, `focus: unknown topic "${t}"`);
        if (seen.has(t)) r.error(where, `focus: duplicate topic "${t}"`);
        seen.add(t);
      }
    }
  }
  if (!Array.isArray(test.exercises) || test.exercises.length === 0) return r.error(where, 'exercises must be a non-empty array');
  const seen = new Set();
  test.exercises.forEach((ex, i) => {
    const id = isObj(ex) ? ex.id : undefined;
    if (id !== undefined) {
      if (seen.has(id)) r.error(where, `duplicate exercise id "${id}"`);
      seen.add(id);
    }
    validateExercise(ex, { ...ctx, where: `${where} ${id || `exercise ${i + 1}`}` });
  });
  if (isNum(test.total_points)) {
    const sum = test.exercises.reduce((s, e) => s + (isObj(e) && isNum(e.points) ? e.points : 0), 0);
    if (Math.abs(sum - test.total_points) > 1e-9) r.warn(where, `exercise points add up to ${sum}, total_points says ${test.total_points}`);
  }
}

/** @param {object} ctx {where, expectedId, fileExists, report} */
export function validateExam(exam, ctx) {
  const { report: r, where } = ctx;
  if (!isObj(exam)) return r.error(where, 'exam.json must contain an object');
  if (exam.id !== ctx.expectedId) r.error(where, `id "${exam.id}" must match the folder name "${ctx.expectedId}"`);
  if (!nonEmpty(exam.name)) r.error(where, 'name is required');
  // A notes-only exam (no tests yet) needs only id, name and notes; the test-related fields are
  // optional for it, but still checked when present.
  const hasTests = Array.isArray(exam.tests) && exam.tests.length > 0;
  const hasNotes = Array.isArray(exam.notes) && exam.notes.length > 0;
  const hasInfo = nonEmpty(exam.info);
  if (exam.info !== undefined && !hasInfo) r.error(where, 'info must be a non-empty string (markdown)');
  if (!hasTests && !hasNotes && !hasInfo) r.error(where, 'an exam needs at least one test, one note or an info text');
  if ((hasTests || exam.duration_min !== undefined) && (!isNum(exam.duration_min) || exam.duration_min <= 0))
    r.error(where, 'duration_min must be a positive number');
  if ((hasTests || exam.total_points !== undefined) && (!isNum(exam.total_points) || exam.total_points <= 0))
    r.error(where, 'total_points must be a positive number');
  const topics = new Set();
  if (!hasTests && exam.topics === undefined) {
    /* notes-only exam without topics */
  } else if (!Array.isArray(exam.topics) || exam.topics.length === 0) r.error(where, 'topics must be a non-empty array of {id, label}');
  else
    exam.topics.forEach((t, i) => {
      if (!isObj(t) || !nonEmpty(t.id) || !SAFE_ID.test(t.id)) return r.error(where, `topic ${i + 1}: invalid id`);
      if (topics.has(t.id)) r.error(where, `duplicate topic "${t.id}"`);
      topics.add(t.id);
      if (!nonEmpty(t.label)) r.error(where, `topic ${t.id}: label is required`);
    });
  if (!Array.isArray(exam.tests)) r.error(where, 'tests must be an array of test ids');
  else {
    const s = new Set();
    for (const id of exam.tests) {
      if (!isStr(id) || !SAFE_ID.test(id)) r.error(where, `invalid test id "${id}"`);
      if (s.has(id)) r.error(where, `test "${id}" listed twice`);
      s.add(id);
    }
  }
  const tf = exam.grading?.true_false;
  if (tf !== undefined) {
    if (!TF_MODES.includes(tf.mode)) r.error(where, `grading.true_false.mode must be one of ${TF_MODES.join(', ')}`);
    if (tf.wrong_penalty !== undefined && (!isNum(tf.wrong_penalty) || tf.wrong_penalty < 0))
      r.error(where, 'grading.true_false.wrong_penalty must be a non-negative number');
  }
  if (!hasTests && exam.generated_structure === undefined) {
    /* notes-only exam without a generated exam */
  } else if (!Array.isArray(exam.generated_structure) || exam.generated_structure.length === 0)
    r.error(where, 'generated_structure must be a non-empty array of groups');
  else {
    const gids = new Set();
    exam.generated_structure.forEach((g, i) => {
      const w = `${where} group ${g && g.id ? g.id : i + 1}`;
      if (!isObj(g) || !nonEmpty(g.id)) return r.error(w, 'id is required');
      if (gids.has(g.id)) r.error(w, 'duplicate group id');
      gids.add(g.id);
      if (!nonEmpty(g.label)) r.error(w, 'label is required');
      if (g.count !== undefined && (!Number.isInteger(g.count) || g.count < 1)) r.error(w, 'count must be a positive integer');
      if (g.part_type !== undefined) {
        if (!PART_TYPES.includes(g.part_type)) r.error(w, `unknown part_type "${g.part_type}"`);
      } else if (!Array.isArray(g.topics) || g.topics.length === 0) r.error(w, 'needs part_type or a non-empty topics array');
      else for (const t of g.topics) if (!topics.has(t)) r.error(w, `unknown topic "${t}"`);
    });
  }
  if (exam.notes !== undefined) {
    if (!Array.isArray(exam.notes)) r.error(where, 'notes must be an array');
    else
      exam.notes.forEach((n, i) => {
        const w = `${where} note ${i + 1}`;
        if (!isObj(n) || !nonEmpty(n.title)) return r.error(w, 'title is required');
        if (!isSafeRelPath(n.file, 'notes')) return r.error(w, `file "${n.file}" must be a relative path under notes/`);
        if (ctx.fileExists && !ctx.fileExists(n.file)) r.error(w, `file not found: ${n.file}`);
      });
  }
  return topics;
}

/** Validate the whole content folder. Returns {errors, warnings, stats}. */
export function validateContent(contentDir) {
  const r = makeReport();
  const stats = { exams: 0, tests: 0, exercises: 0, drafts: 0, published: 0 };
  const read = (file, where) => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      r.error(where, `cannot read JSON: ${e.message}`);
      return undefined;
    }
  };
  const examsFile = join(contentDir, 'exams.json');
  const index = read(examsFile, 'content/exams.json');
  if (!isObj(index) || !Array.isArray(index.exams)) {
    if (index !== undefined) r.error('content/exams.json', 'must be {"exams": [...]}');
    return { ...r, stats };
  }
  const examIds = new Set();
  for (const e of index.exams) {
    if (!isObj(e) || !nonEmpty(e.id) || !SAFE_ID.test(e.id)) {
      r.error('content/exams.json', `invalid exam entry ${JSON.stringify(e)}`);
      continue;
    }
    if (examIds.has(e.id)) r.error('content/exams.json', `duplicate exam "${e.id}"`);
    examIds.add(e.id);
    if (!nonEmpty(e.name)) r.error('content/exams.json', `exam ${e.id}: name is required`);
    const dir = join(contentDir, e.id);
    const where = `content/${e.id}/exam.json`;
    if (!existsSync(join(dir, 'exam.json'))) {
      r.error(where, 'file not found');
      continue;
    }
    stats.exams++;
    const fileExists = (rel) => {
      const abs = resolve(dir, rel);
      return abs.startsWith(resolve(dir) + sep) && existsSync(abs) && statSync(abs).isFile();
    };
    const exam = read(join(dir, 'exam.json'), where);
    if (exam === undefined) continue;
    const topics = validateExam(exam, { where, expectedId: e.id, fileExists, report: r }) || new Set();
    const listed = new Set(Array.isArray(exam.tests) ? exam.tests : []);
    const testsDir = join(dir, 'tests');
    const onDisk = existsSync(testsDir) ? readdirSync(testsDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : [];
    for (const id of onDisk) if (!listed.has(id)) r.error(where, `tests/${id}.json exists but is not listed in "tests"`);
    for (const id of listed) {
      const tw = `content/${e.id}/tests/${id}.json`;
      if (!existsSync(join(testsDir, `${id}.json`))) {
        r.error(tw, 'listed in exam.json but file not found');
        continue;
      }
      const test = read(join(testsDir, `${id}.json`), tw);
      if (test === undefined) continue;
      stats.tests++;
      validateTest(test, { where: tw, expectedId: id, topics, fileExists, report: r });
      for (const ex of Array.isArray(test.exercises) ? test.exercises : []) {
        stats.exercises++;
        if (ex && ex.status === 'draft') stats.drafts++;
        if (ex && ex.status === 'published') stats.published++;
      }
    }
  }
  return { errors: r.errors, warnings: r.warnings, stats };
}

export { makeReport };

// ---------- CLI ----------
const isMain = process.argv[1] && normalize(resolve(process.argv[1])) === normalize(fileURLToPath(import.meta.url));
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const strict = process.argv.includes('--strict');
  const { errors, warnings, stats } = validateContent(join(root, 'content'));
  for (const w of warnings) console.log(`warning  ${w}`);
  for (const e of errors) console.log(`ERROR    ${e}`);
  console.log(
    `\n${stats.exams} exam(s), ${stats.tests} test(s), ${stats.exercises} exercise(s): ` +
      `${stats.published} published, ${stats.drafts} draft. ${errors.length} error(s), ${warnings.length} warning(s).`,
  );
  process.exit(errors.length > 0 || (strict && warnings.length > 0) ? 1 : 0);
}
