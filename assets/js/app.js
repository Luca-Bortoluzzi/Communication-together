// Router and views. All logic that decides grades, visibility, timing or persistence lives in
// pure modules (grading, attempt, data, generate, numeric) covered by tests/. This file only
// wires them to the DOM. Content text is rendered through markdown.js (DOMPurify-sanitized);
// everything else is set with textContent.

import { createStore, browserBackend } from './storage.js';
import {
  createAttempt, loadAttempt, findActive, discardActive, saveAnswer, saveSelfAssessment,
  submitAttempt, remainingMs, listResults, deleteResult,
} from './attempt.js';
import { partPoints, gradeAttempt, formatScore, DEFAULT_TF_GRADING } from './grading.js';
import { parseNumber, describeParse, formatNumber } from './numeric.js';
import {
  loadExams, loadExam, loadTest, loadAllTests, visibleTest, isVisible, sectionize, examSections, splitPractice, drillSlot, retryHref, KIND_LABEL, exKey, hasDraft,
} from './data.js';
import { generateExam, topicDrill, topicCounts } from './generate.js';
import { setMarkdown } from './markdown.js';

// ---------- global state ----------

const store = createStore(browserBackend());
const main = document.getElementById('main');
const banners = document.getElementById('banners');
const srLive = document.getElementById('sr-live');
let disposeView = () => {};

function readPreview() {
  const search = new URLSearchParams(location.search);
  if (search.get('preview') === '1') return true;
  // Also accept #/exam/x?preview=1: move it to the real query string so links keep it.
  const q = location.hash.indexOf('?');
  if (q !== -1 && new URLSearchParams(location.hash.slice(q + 1)).get('preview') === '1') {
    const clean = location.hash.slice(0, q);
    history.replaceState(null, '', `${location.pathname}?preview=1${clean}`);
    return true;
  }
  return false;
}
const preview = readPreview();

// ---------- tiny DOM helper ----------

/** h('div', {class: 'x', onclick: fn}, 'text', childEl) — children strings become text nodes. */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function md(tag, src, attrs = {}) {
  return setMarkdown(h(tag, attrs), src);
}

function badge(kind, text) {
  return h('span', { class: `badge badge-${kind}` }, text || KIND_LABEL[kind] || kind);
}

function draftBadge() {
  return h('span', { class: 'badge badge-draft', title: 'Not visible to students' }, 'DRAFT');
}

function announce(text) {
  srLive.textContent = '';
  setTimeout(() => (srLive.textContent = text), 50);
}

function pts(n) {
  return `${formatScore(n)} ${Number(n) === 1 ? 'pt' : 'pts'}`;
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function fmtDateTime(ms) {
  return new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function fmtClock(ms) {
  const total = Math.ceil(ms / 1000);
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  const two = (x) => String(x).padStart(2, '0');
  return hh > 0 ? `${hh}:${two(mm)}:${two(ss)}` : `${two(mm)}:${two(ss)}`;
}

function setTitle(text) {
  document.title = text ? `${text} · Communication-together` : 'Communication-together';
}

function render(...nodes) {
  main.replaceChildren(...nodes.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
}

function focusMain() {
  const h1 = main.querySelector('h1');
  (h1 || main).setAttribute('tabindex', '-1');
  (h1 || main).focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function errorView(err) {
  console.error(err);
  setTitle('Error');
  render(
    h('h1', {}, 'Something went wrong'),
    h('p', {}, 'The content could not be loaded. Check your connection and reload the page.'),
    h('pre', { class: 'error' }, String(err && err.message ? err.message : err)),
    h('p', {}, h('a', { href: '#/' }, '← Back to the home page')),
  );
}

// ---------- banners ----------

function renderBanners() {
  const items = [];
  if (preview) {
    items.push(h('div', { class: 'banner banner-preview', role: 'status' },
      h('strong', {}, 'Preview mode. '),
      'Draft exercises are shown with a DRAFT label. Students never see them. ',
      h('a', { href: location.pathname + location.hash }, 'Exit preview')));
  }
  if (!store.persistent) {
    items.push(h('div', { class: 'banner banner-warn', role: 'alert' },
      h('strong', {}, 'Your browser is not saving data. '),
      'Answers are kept only while this tab stays open: a reload will lose them. Private browsing or blocked site data can cause this.'));
  }
  banners.replaceChildren(...items);
}

// ---------- theme ----------

const THEMES = ['auto', 'light', 'dark'];
function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'auto') delete root.dataset.theme;
  else root.dataset.theme = theme;
  const light = document.getElementById('hljs-light');
  const dark = document.getElementById('hljs-dark');
  if (light && dark) {
    light.media = theme === 'auto' ? '(prefers-color-scheme: light)' : theme === 'light' ? 'all' : 'not all';
    dark.media = theme === 'auto' ? '(prefers-color-scheme: dark)' : theme === 'dark' ? 'all' : 'not all';
  }
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    const label = theme[0].toUpperCase() + theme.slice(1);
    btn.querySelector('.theme-label').textContent = label;
    btn.setAttribute('aria-label', `Colour theme: ${theme === 'auto' ? 'automatic' : theme}. Change theme`);
  }
}
function initTheme() {
  let theme = 'auto';
  try {
    theme = localStorage.getItem('ct:v1:theme') || 'auto';
  } catch { /* storage blocked: keep auto */ }
  if (!THEMES.includes(theme)) theme = 'auto';
  applyTheme(theme);
  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    try {
      localStorage.setItem('ct:v1:theme', theme);
    } catch { /* ignore */ }
    applyTheme(theme);
  });
}

// ---------- shared loaders ----------

async function loadVisibleTests(examId) {
  const tests = await loadAllTests(examId);
  return tests.map((t) => visibleTest(t, preview)).filter(Boolean);
}

/** Resolve attempt refs to exercises the current viewer may see. */
async function resolveEntries(examId, refs) {
  const ids = [...new Set(refs.map((r) => r.testId))];
  const tests = Object.fromEntries(
    await Promise.all(ids.map(async (id) => [id, await loadTest(examId, id).catch(() => null)])),
  );
  const entries = [];
  let missing = 0;
  for (const r of refs) {
    const t = tests[r.testId];
    const ex = t && (t.exercises || []).find((e) => e.id === r.exId);
    if (!ex || !isVisible(ex, preview)) {
      missing++;
      continue;
    }
    entries.push({ key: exKey(r.testId, r.exId), exercise: ex, test: t });
  }
  return { entries, missing };
}

// ---------- views ----------

async function viewHome() {
  setTitle('');
  const { exams } = await loadExams();
  const tiles = await Promise.all(
    exams.map(async (e) => {
      let past = 0;
      let practice = 0;
      let notes = 0;
      let withTests = false;
      let drafts = false;
      try {
        const exam = await loadExam(e.id);
        notes = (exam.notes || []).length;
        withTests = examSections(exam).includes('past');
        const tests = await loadVisibleTests(e.id);
        const s = sectionize(tests);
        past = s.past.length;
        practice = s.practice.length;
        drafts = tests.some(hasDraft);
      } catch {
        /* exam without content yet */
      }
      return h('li', { class: 'tile' },
        h('a', { href: `#/exam/${e.id}`, class: 'tile-link' },
          h('span', { class: 'tile-short' }, e.short || e.id.toUpperCase()),
          h('span', { class: 'tile-name' }, e.name),
          e.description ? h('span', { class: 'tile-desc' }, e.description) : null,
          h('span', { class: 'tile-meta' },
            [
              notes ? `${notes} note${notes === 1 ? '' : 's'}` : null,
              withTests ? `${past} past exam${past === 1 ? '' : 's'}` : null,
              withTests ? `${practice} practice test${practice === 1 ? '' : 's'}` : null,
            ].filter(Boolean).join(' · ') || 'Exam information',
            preview && drafts ? [' ', draftBadge()] : null)));
    }),
  );
  render(
    h('h1', {}, 'Exams'),
    h('p', { class: 'lead' }, 'Pick an exam to download the notes and practise with past sessions, AI-generated practice tests, topic practice or a generated exam. No account needed: your attempts and results are saved in this browser.'),
    h('ul', { class: 'tiles' }, tiles),
  );
}

function topicChips(exam, ids) {
  return h('ul', { class: 'focus', role: 'list', 'aria-label': 'Topics' }, topicLabels(exam, ids).map((l) => h('li', { class: 'topic-chip' }, l)));
}

function topicLabels(exam, ids) {
  const byId = new Map((exam.topics || []).map((x) => [x.id, x.label]));
  return (ids || []).map((id) => byId.get(id) || id);
}

function testCard(examId, t, exam, level = 'h3') {
  const slot = t.id;
  const active = findActive(store, examId, slot, preview);
  const total = t.exercises.reduce((s, e) => s + (e.points || 0), 0);
  return h('li', { class: 'card test-card' },
    h('div', { class: 'card-head' },
      h(level, {}, h('a', { href: `#/exam/${examId}/test/${t.id}` }, t.title)),
      h('div', { class: 'badges' }, badge(t.kind), preview && hasDraft(t) ? draftBadge() : null)),
    Array.isArray(t.focus) && t.focus.length && exam
      ? topicChips(exam, t.focus)
      : null,
    h('p', { class: 'muted' },
      [t.date ? fmtDate(t.date) : null, `${t.exercises.length} exercise${t.exercises.length === 1 ? '' : 's'}`, pts(total), `${t.duration_min} min`]
        .filter(Boolean).join(' · ')),
    h('a', { class: 'btn btn-primary', href: `#/exam/${examId}/test/${t.id}` }, active ? 'Resume' : 'Open'));
}

async function viewExam(examId) {
  const exam = await loadExam(examId);
  setTitle(exam.short || exam.name);
  const tests = await loadVisibleTests(examId);
  const { past, practice } = sectionize(tests);
  const results = listResults(store, examId).filter((r) => preview || !r.preview);

  const sections = examSections(exam);
  const show = (id) => sections.includes(id);
  const notes = (exam.notes || []).map((n) => {
    const href = `content/${examId}/${n.file}`;
    return h('li', {},
      h('a', { href, target: '_blank', rel: 'noopener' }, n.title, h('span', { class: 'visually-hidden' }, ' (PDF, opens in a new tab)')),
      h('span', { class: 'muted', 'aria-hidden': 'true' }, ' (PDF)'),
      ' · ',
      h('a', { href, download: '', class: 'small' }, 'Download', h('span', { class: 'visually-hidden' }, ` ${n.title}`)),
      n.description ? h('p', { class: 'muted small' }, n.description) : null);
  });

  const resultsTable = results.length
    ? h('div', { class: 'table-wrap' }, h('table', { class: 'results' },
        h('caption', { class: 'visually-hidden' }, 'Your past attempts'),
        h('thead', {}, h('tr', {}, ['Date', 'Test', 'Automatic', 'Self-assessed', 'Estimated', ''].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, results.map((r) =>
          h('tr', {},
            h('td', {}, fmtDateTime(r.submittedAt)),
            h('td', {}, h('a', { href: `#/exam/${examId}/result/${r.attemptId}` }, r.title), ' ', badge(r.kind), r.preview ? [' ', draftBadge()] : null),
            h('td', {}, `${formatScore(r.auto)} / ${formatScore(r.gradable)}`),
            h('td', {}, r.selfMax ? `${formatScore(r.self)} / ${formatScore(r.selfMax)}` : '—'),
            h('td', {}, h('strong', {}, `${formatScore(r.estimated)} / ${formatScore(r.total)}`)),
            h('td', {}, h('button', {
              class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': `Delete result of ${r.title}`,
              onclick: () => {
                if (confirm('Delete this result? This cannot be undone.')) {
                  deleteResult(store, r.attemptId);
                  route();
                }
              },
            }, 'Delete')))))))
    : h('p', { class: 'muted' }, 'No results yet. Finish a test to see your score here.');

  const structure = (exam.generated_structure || []).map((g) => h('li', {}, `${g.count ?? 1} × ${g.label}`));
  const activeGen = findActive(store, examId, 'generated', preview);

  const { full: fullSims, focused: focusedSims } = splitPractice(practice);
  const topicItems = topicCounts(exam, tests, preview).filter((t) => t.count > 0);
  const NAV_LABEL = { topics: 'Train by topic', about: 'About the exam', notes: 'Notes', past: 'Past exams', practice: 'Practice tests', generated: 'Generated exam', results: 'My results' };
  const jump = (id) => (ev) => {
    ev.preventDefault();
    const el = document.getElementById(`sec-${id}`);
    el?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    el?.focus({ preventScroll: true });
  };

  render(
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Exams'), ' / ', exam.short || exam.name),
    h('h1', {}, exam.name),
    show('past')
      ? h('p', { class: 'muted' }, [exam.duration_min ? `${exam.duration_min} minutes` : null, exam.total_points ? `${exam.total_points} points` : null].filter(Boolean).join(' · '))
      : h('p', { class: 'muted' }, notes.length
          ? 'Study material for this exam. Practice tests will be added here when they are ready.'
          : 'Exam information. Notes and practice tests will be added here when they are ready.'),
    sections.length > 1
      ? h('nav', { class: 'section-nav', 'aria-label': 'Sections' },
          sections.map((id) => h('a', { href: `#/exam/${examId}`, onclick: jump(id) }, NAV_LABEL[id])))
      : null,

    show('about') ? h('section', { id: 'sec-about', tabindex: '-1', 'aria-labelledby': 'h-about' },
      h('h2', { id: 'h-about' }, 'About the exam'),
      md('div', exam.info, { class: 'exam-info' }),
      h('p', { class: 'muted small' }, 'Collected by students who took the course. Rules can change from year to year: always check the official course page.')) : null,

    h('section', { id: 'sec-notes', tabindex: '-1', 'aria-labelledby': 'h-notes' },
      h('h2', { id: 'h-notes' }, 'Notes'),
      notes.length
        ? [h('p', { class: 'muted small' }, 'Written by students: they may contain mistakes. Each PDF opens in a new tab.'), h('ul', { class: 'notes' }, notes)]
        : h('p', { class: 'muted' }, 'No notes yet.')),

    show('past') ? h('section', { id: 'sec-past', tabindex: '-1', 'aria-labelledby': 'h-past' },
      h('h2', { id: 'h-past' }, 'Past exams'),
      h('p', { class: 'muted small' }, 'Official exam sessions, newest first, and the professor\'s sample exam. Solutions are written by students and reviewed before publishing.'),
      past.length ? h('ul', { class: 'cards' }, past.map((t) => testCard(examId, t, exam))) : h('p', { class: 'muted' }, 'No past exams published yet.')) : null,

    show('practice') ? h('section', { id: 'sec-practice', tabindex: '-1', 'aria-labelledby': 'h-practice' },
      h('h2', { id: 'h-practice' }, 'Practice tests ', badge('practice')),
      h('p', { class: 'muted small' }, 'Simulations written with AI to practise. They are not past exams and may differ from the real exam.'),
      practice.length
        ? [
            fullSims.length ? [h('h3', {}, 'Full simulations'), h('ul', { class: 'cards' }, fullSims.map((t) => testCard(examId, t, exam, 'h4')))] : null,
            focusedSims.length ? [h('h3', {}, 'Topic simulations'), h('p', { class: 'muted small' }, 'Each one focuses on the topics shown on its card.'), h('ul', { class: 'cards' }, focusedSims.map((t) => testCard(examId, t, exam, 'h4')))] : null,
          ]
        : h('p', { class: 'muted' }, 'No practice tests published yet.')) : null,

    show('topics') ? h('section', { id: 'sec-topics', tabindex: '-1', 'aria-labelledby': 'h-topics' },
      h('h2', { id: 'h-topics' }, 'Train by topic'),
      h('p', { class: 'muted small' }, 'Pick a topic: you get an exam in the real format (same number of questions, same time per point) made only of questions on that topic, drawn from past exams, samples and AI-generated tests.'),
      topicItems.length
        ? h('ul', { class: 'topic-list' }, topicItems.map((t) =>
            h('li', {},
              h('a', { class: 'topic-link', href: `#/exam/${examId}/topic/${t.id}` },
                h('span', { class: 'topic-name' }, t.label),
                h('span', { class: 'muted small' }, h('span', { class: 'visually-hidden' }, ', '), `${t.count} question${t.count === 1 ? '' : 's'}`),
                findActive(store, examId, drillSlot(t.id), preview) ? h('span', { class: 'badge badge-topic' }, h('span', { class: 'visually-hidden' }, ', '), 'In progress') : null))))
        : h('p', { class: 'muted' }, 'No published questions yet.')) : null,

    show('generated') ? h('section', { id: 'sec-generated', tabindex: '-1', 'aria-labelledby': 'h-generated' },
      h('h2', { id: 'h-generated' }, 'Generated exam'),
      h('p', {}, 'A new exam with the same structure as the real one, built from published exercises:'),
      h('ul', { class: 'structure' }, structure),
      h('a', { class: 'btn btn-primary', href: `#/exam/${examId}/generated` }, activeGen ? 'Resume generated exam' : 'Set up a generated exam')) : null,

    show('results') ? h('section', { id: 'sec-results', tabindex: '-1', 'aria-labelledby': 'h-results' },
      h('h2', { id: 'h-results' }, 'My results'),
      h('p', { class: 'muted small' }, 'Saved only in this browser.'),
      resultsTable) : null,
  );
}

async function viewTestIntro(examId, testId) {
  const exam = await loadExam(examId);
  const raw = await loadTest(examId, testId);
  const t = visibleTest(raw, preview);
  if (!t) {
    setTitle('Not available');
    render(h('h1', {}, 'Test not available'), h('p', {}, 'This test has no published exercises yet.'), h('p', {}, h('a', { href: `#/exam/${examId}` }, '← Back')));
    return;
  }
  setTitle(t.title);
  const total = t.exercises.reduce((s, e) => s + (e.points || 0), 0);
  const active = findActive(store, examId, testId, preview);
  const start = () => {
    discardActive(store, examId, testId, preview);
    const a = createAttempt(store, {
      examId, slot: testId, title: t.title, kind: t.kind, durationMin: t.duration_min || exam.duration_min,
      refs: t.exercises.map((e) => ({ testId, exId: e.id })), preview,
    });
    renderBanners();
    location.hash = `#/exam/${examId}/attempt/${a.id}`;
  };
  const isPractice = t.kind === 'practice';
  render(
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Exams'), ' / ', h('a', { href: `#/exam/${examId}` }, exam.short || exam.name), ' / ', t.title),
    h('h1', {}, t.title),
    h('div', { class: 'badges' }, badge(t.kind), preview && hasDraft(t) ? draftBadge() : null),
    isPractice ? h('p', { class: 'note note-warn' }, h('strong', {}, 'AI-generated practice test. '), 'This is not a past exam: it was written with AI to practise, and it may differ from the real exam.') : null,
    isPractice && Array.isArray(t.focus) && t.focus.length ? topicChips(exam, t.focus) : null,
    t.kind === 'sample' ? h('p', { class: 'note' }, 'Sample exam provided as an example of the exam format.') : null,
    h('ul', { class: 'facts' },
      t.date ? h('li', {}, `Date: ${fmtDate(t.date)}`) : null,
      h('li', {}, `${t.exercises.length} exercises, ${pts(total)}`),
      h('li', {}, `Time: ${t.duration_min} minutes. The test is submitted automatically when the time runs out.`),
      h('li', {}, 'Every answer is saved as you type: you can reload the page or come back later, the timer keeps running.'),
      h('li', {}, 'True/false, multiple choice and numeric answers are graded automatically. Open answers are compared with the model solution and self-assessed after submitting.')),
    active
      ? h('div', { class: 'actions' },
          h('a', { class: 'btn btn-primary', href: `#/exam/${examId}/attempt/${active.id}` }, `Resume (${fmtClock(remainingMs(active))} left)`),
          h('button', { class: 'btn', type: 'button', onclick: () => confirm('Discard the attempt in progress and start again?') && start() }, 'Start over'))
      : h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: start }, 'Start the test')),
  );
}

async function viewGenerated(examId) {
  const exam = await loadExam(examId);
  setTitle('Generated exam');
  const active = findActive(store, examId, 'generated', preview);
  const include = h('input', { type: 'checkbox', id: 'inc-practice' });
  const out = h('div', { 'aria-live': 'polite' });
  const start = async () => {
    const tests = await loadAllTests(examId);
    const g = generateExam(exam, tests, { includePractice: include.checked, preview, seed: (Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0 });
    if (g.refs.length === 0) {
      out.replaceChildren(h('p', { class: 'note note-warn' }, 'There are no published exercises to build an exam yet. Try including practice tests, or come back later.'));
      return;
    }
    discardActive(store, examId, 'generated', preview);
    const a = createAttempt(store, {
      examId, slot: 'generated', title: 'Generated exam', kind: 'generated', durationMin: exam.duration_min,
      refs: g.refs, preview, meta: { skipped: g.skipped, includePractice: include.checked },
    });
    location.hash = `#/exam/${examId}/attempt/${a.id}`;
  };
  render(
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Exams'), ' / ', h('a', { href: `#/exam/${examId}` }, exam.short || exam.name), ' / Generated exam'),
    h('h1', {}, 'Generated exam'),
    h('p', {}, `A random exam with the structure of the real one, ${exam.duration_min} minutes. No exercise is repeated. Groups without published exercises are skipped and listed when the exam starts.`),
    h('ul', { class: 'structure' }, (exam.generated_structure || []).map((g) => h('li', {}, `${g.count ?? 1} × ${g.label}`))),
    h('div', { class: 'field-check' }, include, h('label', { for: 'inc-practice' }, 'Also use exercises from AI-generated practice tests')),
    active ? h('p', { class: 'note' }, 'You have a generated exam in progress. ', h('a', { href: `#/exam/${examId}/attempt/${active.id}` }, `Resume it (${fmtClock(remainingMs(active))} left)`), ', or start a new one below (the current one will be discarded).') : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
      if (active && !confirm('Discard the generated exam in progress and start a new one?')) return;
      start().catch(errorView);
    } }, 'Generate and start')),
    out,
  );
}

async function viewTopic(examId, topicId) {
  const exam = await loadExam(examId);
  const topic = (exam.topics || []).find((t) => t.id === topicId);
  const crumbs = (label) => h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Exams'), ' / ', h('a', { href: `#/exam/${examId}` }, exam.short || exam.name), ' / ', h('span', { 'aria-current': 'page' }, label));
  if (!topic) {
    setTitle('Topic not found');
    render(crumbs('Topic'), h('h1', {}, 'Topic not found'), h('p', {}, h('a', { href: `#/exam/${examId}` }, '← Back to the exam')));
    return;
  }
  setTitle(`${topic.label}: topic practice`);
  const slot = drillSlot(topicId);
  const tests = await loadAllTests(examId);
  const sample = topicDrill(exam, tests, topicId, { preview, seed: 1 });
  const active = findActive(store, examId, slot, preview);
  const start = () => {
    if (active && !confirm('Discard the practice in progress on this topic and start a new one?')) return;
    const d = topicDrill(exam, tests, topicId, { preview, seed: (Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0 });
    discardActive(store, examId, slot, preview);
    const a = createAttempt(store, {
      examId, slot, title: `${topic.label}: topic practice`, kind: 'topic', durationMin: d.durationMin, refs: d.refs, preview,
      meta: { topic: topicId, available: d.available },
    });
    location.hash = `#/exam/${examId}/attempt/${a.id}`;
  };
  const n = sample.refs.length;
  render(
    crumbs(topic.label),
    h('h1', {}, `${topic.label}: topic practice`),
    h('div', { class: 'badges' }, badge('topic')),
    active ? h('p', { class: 'note' }, 'You have a practice on this topic in progress. ', h('a', { href: `#/exam/${examId}/attempt/${active.id}` }, `Resume it (${fmtClock(remainingMs(active))} left)`), n ? ', or start a new one below.' : '.') : null,
    n === 0
      ? h('p', { class: 'note note-warn' }, 'There are no published questions on this topic yet.')
      : [
          h('ul', { class: 'facts' },
            h('li', {}, `${sample.available} published question${sample.available === 1 ? '' : 's'} on this topic, from past exams, samples and AI-generated tests.`),
            h('li', {}, sample.available > n
              ? `Each practice draws ${n} of them at random: as many questions as the real exam.`
              : sample.available < sample.size
                ? `Each practice uses all of them, in random order (the real exam has ${sample.size} questions).`
                : `Each practice uses all of them, in random order: as many questions as the real exam.`),
            h('li', {}, 'The time follows the real exam pace: the same minutes per point. Answers are saved as you type.'),
            h('li', {}, 'Questions from AI-generated tests are labelled as such.')),
          h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: start }, active ? 'Start a new practice' : 'Start the practice')),
        ],
    h('p', {}, h('a', { href: `#/exam/${examId}` }, '← Back to the exam')),
  );
}

// ----- exercise rendering (attempt and result share it) -----

function exerciseHeader(n, entry, extra) {
  const ex = entry.exercise;
  return h('header', { class: 'ex-head' },
    h('h2', { id: `ex-${n}` }, `Exercise ${n} `, h('span', { class: 'ex-points' }, `(${pts(ex.points)})`)),
    h('div', { class: 'badges' },
      preview && ex.status === 'draft' ? draftBadge() : null,
      entry.test && entry.test.kind === 'practice' ? badge('practice') : null,
      extra || null),
  );
}

function exerciseBody(entry, examId) {
  const ex = entry.exercise;
  const nodes = [];
  if (ex.text) nodes.push(md('div', ex.text, { class: 'ex-text' }));
  for (const img of ex.images || []) {
    nodes.push(h('figure', { class: 'ex-figure' }, h('img', { src: `content/${examId}/${img.src}`, alt: img.alt, loading: 'lazy' })));
  }
  return nodes;
}

function adminNotes(ex) {
  if (!preview || !ex.admin_notes) return null;
  return h('aside', { class: 'admin-notes' }, h('strong', {}, 'Admin notes (preview only): '), ex.admin_notes);
}

function sourceLine(ex) {
  return h('p', { class: 'muted small source' }, `Source: ${ex.source}`, ex.solution_author === 'ai' ? ' · solution drafted with AI assistance, reviewed by the admin' : '');
}

function partInput(attempt, entry, partIndex, part, points, onSaved) {
  const key = entry.key;
  const saved = attempt.answers[key]?.[partIndex];
  const id = `${key.replace(/[^a-z0-9]/gi, '_')}_${partIndex}`;
  const save = (value) => {
    saveAnswer(store, attempt, key, partIndex, value);
    onSaved();
  };
  const head = h('div', { class: 'part-head' },
    h('h3', {}, `Part ${part.label || partIndex + 1}`, ' ', h('span', { class: 'muted small' }, `(${pts(points)})`)));
  const body = [];
  if (part.text) body.push(md('div', part.text, { class: 'part-text' }));

  switch (part.type) {
    case 'true_false': {
      const values = Array.isArray(saved) ? [...saved] : part.statements.map(() => null);
      const list = h('ol', { class: 'tf-list' });
      part.statements.forEach((st, i) => {
        const name = `${id}_s${i}`;
        const textId = `${name}_text`;
        const radios = [true, false].map((v) => {
          const rid = `${name}_${v}`;
          return h('span', { class: 'tf-choice' },
            h('input', {
              type: 'radio', name, id: rid, value: String(v), checked: values[i] === v,
              onchange: () => { values[i] = v; save([...values]); },
            }),
            h('label', { for: rid }, v ? 'True' : 'False'));
        });
        const clear = h('button', {
          type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': `Clear answer to statement ${i + 1}`,
          onclick: () => {
            values[i] = null;
            list.querySelectorAll(`input[name="${name}"]`).forEach((r) => (r.checked = false));
            save([...values]);
          },
        }, 'Clear');
        list.append(h('li', {},
          h('div', { role: 'radiogroup', 'aria-labelledby': textId, class: 'tf-row' },
            md('div', st.text, { id: textId, class: 'tf-text' }),
            h('div', { class: 'tf-controls' }, radios, clear))));
      });
      body.push(list);
      break;
    }
    case 'choice': {
      const chosen = new Set(Array.isArray(saved) ? saved : []);
      const type = part.multiple ? 'checkbox' : 'radio';
      const group = h('div', { role: part.multiple ? 'group' : 'radiogroup', class: 'choice-list', 'aria-label': `Part ${part.label || partIndex + 1} options` });
      if (part.multiple) body.push(h('p', { class: 'muted small' }, 'One or more answers may be correct.'));
      for (const o of part.options) {
        const oid = `${id}_o_${o.id}`;
        group.append(h('div', { class: 'choice' },
          h('input', {
            type, name: `${id}_choice`, id: oid, value: o.id, checked: chosen.has(o.id),
            onchange: (ev) => {
              if (!part.multiple) chosen.clear();
              if (ev.target.checked) chosen.add(o.id);
              else chosen.delete(o.id);
              save([...chosen]);
            },
          }),
          md('label', o.text, { for: oid })));
      }
      body.push(group);
      break;
    }
    case 'numeric': {
      const values = Array.isArray(saved) ? [...saved] : part.numeric.map(() => '');
      const fields = h('div', { class: 'numeric-fields' });
      part.numeric.forEach((f, i) => {
        const fid = `${id}_n${i}`;
        const hint = h('span', { class: 'num-hint muted small', id: `${fid}_hint`, 'aria-live': 'polite' }, describeParse(parseNumber(values[i])));
        const input = h('input', {
          type: 'text', id: fid, inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false',
          value: values[i] ?? '', 'aria-describedby': `${fid}_hint`,
          oninput: (ev) => {
            values[i] = ev.target.value;
            const r = parseNumber(values[i]);
            hint.textContent = describeParse(r);
            input.classList.toggle('invalid', !r.ok && r.reason !== 'empty');
            save([...values]);
          },
        });
        fields.append(h('div', { class: 'num-field' },
          h('label', { for: fid }, f.label || `Value ${i + 1}`),
          h('div', { class: 'num-input' }, input, f.unit ? h('span', { class: 'unit' }, f.unit) : null),
          hint));
      });
      body.push(h('p', { class: 'muted small' }, 'Use a dot or a comma for decimals; fractions (3/4) and scientific notation (1.2e-3) are accepted.'), fields);
      break;
    }
    case 'open': {
      const tid = `${id}_open`;
      body.push(
        h('label', { for: tid, class: 'muted small' }, 'Your answer (optional): write it here or on paper. After submitting you compare it with the model solution and assess it yourself.'),
        h('textarea', { id: tid, rows: '5', oninput: (ev) => save(ev.target.value) }, typeof saved === 'string' ? saved : ''));
      break;
    }
  }
  return h('section', { class: `part part-${part.type}` }, head, body);
}

async function viewAttempt(examId, attemptId) {
  const exam = await loadExam(examId);
  let attempt = loadAttempt(store, attemptId);
  if (!attempt) {
    setTitle('Attempt not found');
    render(h('h1', {}, 'Attempt not found'), h('p', {}, 'It may have been started in another browser, or the browser data was cleared.'), h('p', {}, h('a', { href: `#/exam/${examId}` }, '← Back')));
    return;
  }
  if (attempt.submitted) {
    location.replace(`#/exam/${examId}/result/${attemptId}`);
    return;
  }
  const { entries, missing } = await resolveEntries(examId, attempt.refs);
  const tfGrading = exam.grading?.true_false || DEFAULT_TF_GRADING;
  setTitle(attempt.title);

  let done = false;
  const doSubmit = (reason) => {
    if (done) return;
    done = true;
    const r = submitAttempt(store, attempt, entries, tfGrading, reason);
    attempt = r.attempt;
    cleanup();
    if (reason === 'timeout') announce('Time is up. Your test was submitted automatically.');
    location.replace(`#/exam/${examId}/result/${attempt.id}`);
  };

  // Timer: always recomputed from startedAt, so background tabs and reloads stay correct.
  const clock = h('span', { class: 'timer-clock', role: 'timer', 'aria-label': 'Time left' }, fmtClock(remainingMs(attempt)));
  const saveState = h('span', { class: 'save-state muted small' }, store.persistent ? 'Saved' : 'Not saved (storage blocked)');
  const announced = new Set();
  const tick = () => {
    const left = remainingMs(attempt);
    clock.textContent = fmtClock(left);
    clock.classList.toggle('timer-low', left <= 5 * 60_000);
    for (const m of [10, 5, 1]) {
      if (left <= m * 60_000 && left > (m - 1) * 60_000 && !announced.has(m)) {
        announced.add(m);
        announce(`${m} minute${m === 1 ? '' : 's'} left.`);
      }
    }
    if (left <= 0) doSubmit('timeout');
  };
  const interval = setInterval(tick, 1000);
  const onVisible = () => {
    if (document.visibilityState === 'visible') {
      const fresh = loadAttempt(store, attempt.id);
      if (fresh && fresh.submitted) {
        done = true;
        cleanup();
        location.replace(`#/exam/${examId}/result/${attempt.id}`);
        return;
      }
      tick();
    }
  };
  document.addEventListener('visibilitychange', onVisible);
  function cleanup() {
    clearInterval(interval);
    document.removeEventListener('visibilitychange', onVisible);
  }
  disposeView = cleanup;

  if (remainingMs(attempt) <= 0) {
    doSubmit('timeout');
    return;
  }

  let saveTimer;
  const onSaved = () => {
    renderBanners();
    saveState.textContent = store.persistent ? 'Saved' : 'Not saved (storage blocked)';
    saveState.classList.add('flash');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveState.classList.remove('flash'), 600);
  };

  const exNodes = entries.map((entry, idx) => {
    const ex = entry.exercise;
    const ptsArr = partPoints(ex);
    return h('article', { class: 'card exercise', 'aria-labelledby': `ex-${idx + 1}` },
      exerciseHeader(idx + 1, entry),
      exerciseBody(entry, examId),
      ex.parts.map((p, i) => partInput(attempt, entry, i, p, ptsArr[i], onSaved)),
      adminNotes(ex));
  });

  const total = entries.reduce((s, e) => s + (e.exercise.points || 0), 0);
  const skipped = attempt.meta?.skipped || [];
  render(
    h('div', { class: 'timer-bar', role: 'region', 'aria-label': 'Test status' },
      h('div', { class: 'timer-left' }, h('span', { class: 'muted small' }, 'Time left '), clock),
      saveState,
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => confirm('Submit your answers now? You will not be able to change them afterwards.') && doSubmit('manual') }, 'Submit')),
    h('h1', {}, attempt.title),
    h('div', { class: 'badges' }, badge(attempt.kind), attempt.preview ? draftBadge() : null),
    attempt.kind === 'practice' ? h('p', { class: 'note note-warn' }, h('strong', {}, 'AI-generated practice test. '), 'Not a past exam.') : null,
    h('p', { class: 'muted' }, `${entries.length} exercises · ${pts(total)} · answers are saved automatically`),
    skipped.length ? h('div', { class: 'note note-warn' }, h('strong', {}, 'Some groups were skipped '), '(no published exercises available):',
      h('ul', {}, skipped.map((s) => h('li', {}, `${s.label}: ${s.found} of ${s.wanted}`)))) : null,
    missing ? h('p', { class: 'note note-warn' }, `${missing} exercise(s) of this attempt are no longer available and were removed.`) : null,
    exNodes,
    h('div', { class: 'actions end' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => confirm('Submit your answers now? You will not be able to change them afterwards.') && doSubmit('manual') }, 'Submit the test')),
  );
}

// ----- result view -----

function mark(correct) {
  if (correct === true) return h('span', { class: 'mark mark-ok' }, h('span', { 'aria-hidden': 'true' }, '✓ '), 'Correct');
  if (correct === false) return h('span', { class: 'mark mark-ko' }, h('span', { 'aria-hidden': 'true' }, '✗ '), 'Wrong');
  return h('span', { class: 'mark mark-none' }, 'Not answered');
}

function partReview(attempt, entry, partIndex, part, graded, exam, onSelf) {
  const key = entry.key;
  const ans = attempt.answers[key]?.[partIndex];
  const nodes = [
    h('div', { class: 'part-head' },
      h('h3', {}, `Part ${part.label || partIndex + 1}`),
      graded.gradable
        ? h('span', { class: 'part-score' }, `${formatScore(graded.score)} / ${pts(graded.max)}`)
        : h('span', { class: 'part-score muted' }, `Self-assessed · ${pts(graded.max)}`)),
  ];
  if (part.text) nodes.push(md('div', part.text, { class: 'part-text' }));
  switch (part.type) {
    case 'true_false':
      nodes.push(h('ol', { class: 'tf-review' }, part.statements.map((st, i) => {
        const given = Array.isArray(ans) ? ans[i] : null;
        return h('li', {},
          md('div', st.text, { class: 'tf-text' }),
          h('p', { class: 'review-line' },
            'Your answer: ', h('strong', {}, given === true ? 'True' : given === false ? 'False' : '—'),
            ' · Correct: ', h('strong', {}, st.answer ? 'True' : 'False'), ' ', mark(graded.items[i]?.correct)),
          st.explanation ? md('div', st.explanation, { class: 'explanation' }) : null);
      })));
      break;
    case 'choice': {
      const chosen = new Set(Array.isArray(ans) ? ans : []);
      nodes.push(h('ul', { class: 'choice-review' }, part.options.map((o) => {
        const isCorrect = part.correct.includes(o.id);
        return h('li', { class: isCorrect ? 'is-correct' : chosen.has(o.id) ? 'is-wrong' : '' },
          h('span', { class: 'choice-flags' }, chosen.has(o.id) ? 'Your choice' : '', chosen.has(o.id) && isCorrect ? ' · ' : '', isCorrect ? 'Correct answer' : ''),
          md('div', o.text));
      })), h('p', {}, mark(graded.items[0]?.correct)));
      break;
    }
    case 'numeric':
      nodes.push(h('ul', { class: 'num-review' }, part.numeric.map((f, i) => {
        const raw = Array.isArray(ans) ? ans[i] : '';
        const parsed = parseNumber(raw);
        const tol = f.abs_tol !== undefined ? `± ${formatNumber(f.abs_tol)}` : `± ${formatNumber((f.rel_tol ?? 0.02) * 100)}%`;
        return h('li', {},
          h('strong', {}, `${f.label || `Value ${i + 1}`}: `),
          'your answer ', h('code', {}, raw ? String(raw) : '—'),
          parsed.ok ? ` (read as ${formatNumber(parsed.value)})` : '',
          ' · expected ', h('code', {}, `${formatNumber(f.value)}${f.unit ? ` ${f.unit}` : ''}`), ` (${tol}) `,
          mark(graded.items[i]?.correct));
      })));
      break;
    case 'open': {
      if (typeof ans === 'string' && ans.trim()) nodes.push(h('div', { class: 'your-open' }, h('p', { class: 'muted small' }, 'Your answer:'), h('pre', { class: 'open-answer' }, ans)));
      const current = attempt.selfAssessment[key]?.[partIndex];
      const name = `self_${key.replace(/[^a-z0-9]/gi, '_')}_${partIndex}`;
      const opts = [[1, 'Fully correct'], [0.5, 'Partly correct'], [0, 'Wrong or missing']];
      nodes.push(h('fieldset', { class: 'self-assess' },
        h('legend', {}, 'Compare with the model solution below, then assess yourself:'),
        opts.map(([v, label]) => {
          const rid = `${name}_${String(v).replace('.', '_')}`;
          return h('span', { class: 'self-opt' },
            h('input', { type: 'radio', name, id: rid, checked: current === v, onchange: () => onSelf(key, partIndex, v) }),
            h('label', { for: rid }, `${label} (${formatScore(v * graded.max)})`));
        })));
      break;
    }
  }
  if (part.solution) {
    nodes.push(h('details', { class: 'solution', open: part.type === 'open' },
      h('summary', {}, part.type === 'open' ? 'Model solution' : 'Solution'),
      md('div', part.solution)));
  }
  return h('section', { class: `part part-${part.type}` }, nodes);
}

async function viewResult(examId, attemptId) {
  const exam = await loadExam(examId);
  let attempt = loadAttempt(store, attemptId);
  if (!attempt) {
    setTitle('Result not found');
    render(h('h1', {}, 'Result not found'), h('p', {}, 'It may have been deleted, or the browser data was cleared.'), h('p', {}, h('a', { href: `#/exam/${examId}` }, '← Back')));
    return;
  }
  if (!attempt.submitted) {
    location.replace(`#/exam/${examId}/attempt/${attemptId}`);
    return;
  }
  const { entries, missing } = await resolveEntries(examId, attempt.refs);
  const tfGrading = exam.grading?.true_false || DEFAULT_TF_GRADING;
  setTitle(`Result · ${attempt.title}`);

  const summary = h('div', { class: 'score-summary', role: 'region', 'aria-label': 'Score summary' });
  const drawSummary = () => {
    const g = gradeAttempt(entries, attempt.answers, attempt.selfAssessment, tfGrading);
    summary.replaceChildren(
      h('div', { class: 'score-main' },
        h('span', { class: 'score-big' }, `${formatScore(g.estimated)} / ${formatScore(g.total)}`),
        h('span', { class: 'muted' }, ' estimated')),
      h('dl', { class: 'score-detail' },
        h('div', {}, h('dt', {}, 'Graded automatically'), h('dd', {}, `${formatScore(g.auto)} / ${formatScore(g.gradable)}`)),
        h('div', {}, h('dt', {}, 'Self-assessed (open parts)'), h('dd', {}, g.selfMax ? `${formatScore(g.self)} / ${formatScore(g.selfMax)}` : '—'))),
      g.selfMissing ? h('p', { class: 'muted small' }, `${g.selfMissing} open part${g.selfMissing === 1 ? '' : 's'} still to self-assess: they count as 0 until you do.`) : null,
      h('p', { class: 'muted small' }, 'The self-assessed points are your own estimate and are kept separate from the automatic score.'));
    return g;
  };
  let graded = drawSummary();

  const onSelf = (key, partIndex, v) => {
    attempt = saveSelfAssessment(store, attempt, key, partIndex, v, entries, tfGrading);
    graded = drawSummary();
    announce(`Estimated score ${formatScore(graded.estimated)} out of ${formatScore(graded.total)}.`);
  };

  const exNodes = entries.map((entry, idx) => {
    const g = graded.exercises.find((x) => x.key === entry.key);
    const ex = entry.exercise;
    return h('article', { class: 'card exercise', 'aria-labelledby': `ex-${idx + 1}` },
      exerciseHeader(idx + 1, entry),
      exerciseBody(entry, examId),
      ex.parts.map((p, i) => partReview(attempt, entry, i, p, g.parts[i], exam, onSelf)),
      sourceLine(ex),
      adminNotes(ex));
  });

  render(
    h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Exams'), ' / ', h('a', { href: `#/exam/${examId}` }, exam.short || exam.name), ' / Result'),
    h('h1', {}, `Result: ${attempt.title}`),
    h('div', { class: 'badges' }, badge(attempt.kind), attempt.preview ? draftBadge() : null),
    h('p', { class: 'muted' }, `Submitted ${fmtDateTime(attempt.submittedAt)}${attempt.submitReason === 'timeout' ? ' automatically when the time ran out' : ''}.`),
    summary,
    missing ? h('p', { class: 'note note-warn' }, `${missing} exercise(s) of this attempt are no longer available and are not shown.`) : null,
    exNodes,
    h('div', { class: 'actions' },
      h('a', { class: 'btn', href: `#/exam/${examId}` }, '← Back to the exam'),
      h('a', { class: 'btn btn-primary', href: retryHref(examId, attempt) },
        attempt.kind === 'generated' ? 'New generated exam' : attempt.kind === 'topic' ? 'New practice on this topic' : 'Try again')),
  );
}

// ---------- router ----------

const ROUTES = [
  [/^#?\/?$/, () => viewHome()],
  [/^#\/exam\/([a-z0-9-]+)\/?$/, (m) => viewExam(m[1])],
  [/^#\/exam\/([a-z0-9-]+)\/test\/([a-z0-9-]+)$/, (m) => viewTestIntro(m[1], m[2])],
  [/^#\/exam\/([a-z0-9-]+)\/generated$/, (m) => viewGenerated(m[1])],
  [/^#\/exam\/([a-z0-9-]+)\/topic\/([a-z0-9-]+)$/, (m) => viewTopic(m[1], m[2])],
  [/^#\/exam\/([a-z0-9-]+)\/attempt\/([a-z0-9-]+)$/, (m) => viewAttempt(m[1], m[2])],
  [/^#\/exam\/([a-z0-9-]+)\/result\/([a-z0-9-]+)$/, (m) => viewResult(m[1], m[2])],
];

async function route() {
  disposeView();
  disposeView = () => {};
  renderBanners();
  const hash = location.hash.split('?')[0] || '#/';
  for (const [re, view] of ROUTES) {
    const m = re.exec(hash);
    if (m) {
      try {
        await view(m);
        renderBanners();
        focusMain();
      } catch (err) {
        errorView(err);
      }
      return;
    }
  }
  setTitle('Not found');
  render(h('h1', {}, 'Page not found'), h('p', {}, h('a', { href: '#/' }, '← Home')));
}

initTheme();
window.addEventListener('hashchange', route);
route();
