// Markdown + KaTeX + highlight.js rendering.
// Pipeline: protect $...$ / $$...$$ with placeholders -> marked -> DOMPurify -> KaTeX into placeholders.
// Math is protected first so that marked does not eat underscores or asterisks inside formulas.
// protectMath is pure and unit tested; renderMarkdown needs the browser globals loaded by index.html
// (marked, DOMPurify, katex, hljs), all pinned with SRI hashes.

const PH = (i) => `KATEXPLACEHOLDER${i}END`;

/**
 * Replace math with placeholders, skipping fenced code, inline code and escaped dollars (\$).
 * @returns {{text: string, math: Array<{tex: string, display: boolean}>}}
 */
export function protectMath(src) {
  const math = [];
  let out = '';
  let i = 0;
  const n = src.length;
  let lineStart = true;
  while (i < n) {
    // fenced code block: ``` or ~~~ at the start of a line, copied verbatim until the closing fence
    if (lineStart) {
      const m = /^[ \t]{0,3}(```+|~~~+)/.exec(src.slice(i, i + 64));
      if (m) {
        const fence = m[1];
        const close = src.indexOf('\n' + fence, i + m[0].length);
        let end;
        if (close === -1) end = n;
        else {
          const eol = src.indexOf('\n', close + 1 + fence.length);
          end = eol === -1 ? n : eol;
        }
        out += src.slice(i, end);
        i = end;
        lineStart = false;
        continue;
      }
    }
    const c = src[i];
    if (c === '\\' && src[i + 1] === '$') {
      out += '\\$';
      i += 2;
      lineStart = false;
      continue;
    }
    if (c === '`') {
      let ticks = 0;
      while (src[i + ticks] === '`') ticks++;
      const fence = '`'.repeat(ticks);
      const close = src.indexOf(fence, i + ticks);
      if (close !== -1) {
        out += src.slice(i, close + ticks);
        i = close + ticks;
        lineStart = false;
        continue;
      }
    }
    if (c === '$') {
      const display = src[i + 1] === '$';
      const open = display ? 2 : 1;
      const closer = display ? '$$' : '$';
      let j = i + open;
      let found = -1;
      while (j < n) {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src.startsWith(closer, j)) {
          found = j;
          break;
        }
        if (!display && src[j] === '\n' && src[j + 1] === '\n') break; // inline math never spans paragraphs
        j++;
      }
      const tex = found === -1 ? '' : src.slice(i + open, found);
      if (found !== -1 && tex.trim() !== '') {
        math.push({ tex, display });
        out += display ? `\n\n${PH(math.length - 1)}\n\n` : PH(math.length - 1);
        i = found + closer.length;
        lineStart = false;
        continue;
      }
    }
    out += c;
    lineStart = c === '\n';
    i++;
  }
  return { text: out, math };
}

export const PLACEHOLDER_RE = /KATEXPLACEHOLDER(\d+)END/g;

/** Render trusted-schema, untrusted-content markdown to sanitized HTML (browser only). */
export function renderMarkdown(src) {
  const g = globalThis;
  const { text, math } = protectMath(String(src ?? ''));
  let html = g.marked ? g.marked.parse(text, { gfm: true, breaks: false }) : escapeHtml(text);
  html = g.DOMPurify ? g.DOMPurify.sanitize(html) : escapeHtml(text);
  return html.replace(PLACEHOLDER_RE, (_, k) => {
    const m = math[Number(k)];
    if (!m) return '';
    if (!g.katex) return escapeHtml(m.display ? `$$${m.tex}$$` : `$${m.tex}$`);
    try {
      return g.katex.renderToString(m.tex, { displayMode: m.display, throwOnError: false, output: 'html', trust: false, strict: 'ignore' });
    } catch {
      return escapeHtml(m.tex);
    }
  });
}

/** Set an element's content from markdown and highlight code blocks inside it. */
export function setMarkdown(el, src) {
  el.innerHTML = renderMarkdown(src); // sanitized by DOMPurify; KaTeX output has trust:false
  el.classList.add('md');
  if (globalThis.hljs) {
    el.querySelectorAll('pre code').forEach((block) => globalThis.hljs.highlightElement(block));
  }
  return el;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}
