import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseInlineMarkdown,
  parseLatexMath,
  parseMarkdownBlocks,
  sanitizeMarkdownUrl,
  tokenizeCodeLine,
} from './markdownAst.ts';

test('parses headings, paragraphs, bold, italic, bold+italic, and Hindi Devanagari cleanly', () => {
  const md = [
    '# Gauss Law (गॉस का नियम)',
    '',
    '## Key Statement',
    'Electric flux equals ***total enclosed charge*** divided by **permittivity** in *vacuum*.',
    '',
    '### मुख्य बिंदु',
    'यहाँ **स्थिरवैद्युत फ्लक्स** और *विद्युत क्षेत्र* का संबंध दिया गया है।',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0]?.type, 'heading');
  assert.equal(blocks[0].type === 'heading' && blocks[0].level, 1);
  assert.equal(blocks[1]?.type, 'heading');
  assert.equal(blocks[1].type === 'heading' && blocks[1].level, 2);
  assert.equal(blocks[2]?.type, 'paragraph');

  const paraChildren = blocks[2].type === 'paragraph' ? blocks[2].children : [];
  assert.ok(paraChildren.some((n) => n.type === 'boldItalic'));
  assert.ok(paraChildren.some((n) => n.type === 'bold'));
  assert.ok(paraChildren.some((n) => n.type === 'italic'));

  // Hindi conjuncts stay intact in plain text nodes
  const hiPara = blocks[4];
  assert.equal(hiPara?.type, 'paragraph');
  assert.ok(
    hiPara.type === 'paragraph' &&
      hiPara.children.some((n) => n.type === 'bold' && n.children[0]?.type === 'text' && n.children[0].text === 'स्थिरवैद्युत फ्लक्स')
  );
});

test('parses nested bullet and ordered lists accurately', () => {
  const md = [
    '1. First law',
    '   - Sub bullet A',
    '   - Sub bullet B',
    '2. Second law',
    '   1. Nested step one',
    '   2. Nested step two',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 1);
  const rootList = blocks[0];
  assert.equal(rootList.type, 'list');
  if (rootList.type === 'list') {
    assert.equal(rootList.ordered, true);
    assert.equal(rootList.items.length, 2);
    assert.equal(rootList.items[0].subLists.length, 1);
    assert.equal(rootList.items[0].subLists[0].ordered, false);
    assert.equal(rootList.items[0].subLists[0].items.length, 2);
    assert.equal(rootList.items[1].subLists[0].ordered, true);
  }
});

test('parses GFM tables with column alignments and inline formatting', () => {
  const md = [
    '| Quantity | Formula | Unit |',
    '| :--- | :---: | ---: |',
    '| Force | $F = ma$ | **Newton** |',
    '| Work | `W = F * d` | Joule |',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 1);
  const table = blocks[0];
  assert.equal(table.type, 'table');
  if (table.type === 'table') {
    assert.deepEqual(table.alignments, ['left', 'center', 'right']);
    assert.equal(table.headers.length, 3);
    assert.equal(table.rows.length, 2);
    assert.equal(table.rows[0][1][0]?.type, 'math');
    assert.equal(table.rows[0][2][0]?.type, 'bold');
    assert.equal(table.rows[1][1][0]?.type, 'code');
  }
});

test('parses fenced code blocks and tokenizes keywords, strings, comments, numbers', () => {
  const md = [
    '```python',
    '# Calculate area',
    'def area(r):',
    '    return 3.14 * r',
    '```',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 1);
  const codeBlock = blocks[0];
  assert.equal(codeBlock.type, 'code');
  if (codeBlock.type === 'code') {
    assert.equal(codeBlock.language, 'python');
    const lines = codeBlock.code.split('\n');
    const commentTokens = tokenizeCodeLine(lines[0], 'python');
    assert.equal(commentTokens[0]?.kind, 'comment');
    const defTokens = tokenizeCodeLine(lines[1], 'python');
    assert.equal(defTokens[0]?.kind, 'keyword');
    assert.equal(defTokens[2]?.kind, 'function');
  }
});

test('parses blockquotes, callouts, horizontal dividers, and sanitizes unsafe URLs', () => {
  const md = [
    '> **Important:** Remember SI units in every board numerical.',
    '',
    '---',
    '',
    '[Safe](https://ncert.nic.in) and [XSS](javascript:alert(1))',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0]?.type, 'blockquote');
  if (blocks[0]?.type === 'blockquote') {
    assert.equal(blocks[0].calloutTone, 'important');
  }
  assert.equal(blocks[1]?.type, 'hr');
  const para = blocks[2];
  assert.equal(para?.type, 'paragraph');
  if (para?.type === 'paragraph') {
    assert.ok(para.children.some((n) => n.type === 'link' && n.href === 'https://ncert.nic.in/'));
    assert.ok(!para.children.some((n) => n.type === 'link' && n.href.includes('javascript:')));
  }
  assert.equal(sanitizeMarkdownUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeMarkdownUrl('data:text/html,<script>'), null);
});

test('parses inline and block LaTeX math fractions, roots, Greek symbols, and sup/sub', () => {
  const md = [
    '$$E = \\frac{1}{4\\pi\\varepsilon_0} \\frac{q}{r^2}$$',
    '',
    'Inline $\\sqrt{x^2 + y^2}$ and water $H_{2}O$ plus HTML H<sub>2</sub>SO<sub>4</sub>.',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0]?.type, 'mathBlock');
  const fracNodes = parseLatexMath('\\frac{1}{4\\pi\\varepsilon_0}');
  assert.equal(fracNodes[0]?.type, 'frac');
  const sqrtNodes = parseLatexMath('\\sqrt{x^2 + y^2}');
  assert.equal(sqrtNodes[0]?.type, 'sqrt');

  const inline = parseInlineMarkdown('H<sub>2</sub>SO<sub>4</sub> and E = mc^2^');
  assert.ok(inline.some((n) => n.type === 'sub'));
  assert.ok(inline.some((n) => n.type === 'sup'));
  assert.ok(!inline.some((n) => n.type === 'text' && n.text.includes('<sub>')));
});

test('preserves underscores inside variable names without misparsing as italics', () => {
  const inline = parseInlineMarkdown('Use max_upload_limit_mb and *valid italic* text.');
  assert.ok(inline.some((n) => n.type === 'text' && n.text.includes('max_upload_limit_mb')));
  assert.ok(inline.some((n) => n.type === 'italic'));
});
