import { test } from 'node:test';
import assert from 'node:assert/strict';
import { protectMath, escapeHtml } from '../assets/js/markdown.js';

test('inline and display math are replaced by placeholders', () => {
  const { text, math } = protectMath('Risk $R_T = \\frac{1}{n}\\sum_i x_i$ and\n\n$$a*b*c$$');
  assert.equal(math.length, 2);
  assert.equal(math[0].display, false);
  assert.equal(math[0].tex, 'R_T = \\frac{1}{n}\\sum_i x_i');
  assert.equal(math[1].display, true);
  assert.ok(!text.includes('$'));
  assert.match(text, /KATEXPLACEHOLDER0END/);
});

test('code fences, inline code and escaped dollars are left alone', () => {
  const src = 'Price \\$5 and `x = $y$` here\n```python\ns = "$a$"\n```\nthen $z$';
  const { text, math } = protectMath(src);
  assert.equal(math.length, 1);
  assert.equal(math[0].tex, 'z');
  assert.match(text, /`x = \$y\$`/);
  assert.match(text, /s = "\$a\$"/);
  assert.match(text, /\\\$5/);
});

test('unclosed dollar is kept as text', () => {
  const { text, math } = protectMath('costs $5 only');
  assert.equal(math.length, 0);
  assert.equal(text, 'costs $5 only');
});

test('escapeHtml', () => {
  assert.equal(escapeHtml('<img src=x onerror=1>'), '&lt;img src=x onerror=1&gt;');
});
