/**
 * Pure, XSS-Safe Markdown, GFM Table, Syntax Tokenizer & LaTeX Math AST Parser
 * Designed for Vidya AI (supports English + Hindi Devanagari seamlessly).
 */

export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: InlineNode[] }
  | { type: 'italic'; children: InlineNode[] }
  | { type: 'boldItalic'; children: InlineNode[] }
  | { type: 'strike'; children: InlineNode[] }
  | { type: 'highlight'; children: InlineNode[] }
  | { type: 'code'; code: string }
  | { type: 'math'; tex: string }
  | { type: 'sup'; children: InlineNode[] }
  | { type: 'sub'; children: InlineNode[] }
  | { type: 'link'; label: InlineNode[]; href: string };

export interface ListItemNode {
  children: InlineNode[];
  subLists: Extract<MarkdownBlockNode, { type: 'list' }>[];
}

export type CalloutTone = 'info' | 'important' | 'warning' | 'tip';

export type MarkdownBlockNode =
  | { type: 'heading'; level: 1 | 2 | 3; children: InlineNode[] }
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'mathBlock'; tex: string }
  | { type: 'hr' }
  | { type: 'blockquote'; blocks: MarkdownBlockNode[]; calloutTone?: CalloutTone; calloutTitle?: string }
  | { type: 'list'; ordered: boolean; start?: number; items: ListItemNode[] }
  | {
      type: 'table';
      headers: InlineNode[][];
      alignments: Array<'left' | 'center' | 'right'>;
      rows: InlineNode[][][];
    };

export type CodeTokenKind = 'plain' | 'keyword' | 'string' | 'number' | 'comment' | 'operator' | 'function';

export interface CodeToken {
  kind: CodeTokenKind;
  value: string;
}

export type MathNode =
  | { type: 'text'; value: string }
  | { type: 'frac'; num: MathNode[]; den: MathNode[] }
  | { type: 'sqrt'; index?: MathNode[]; radicand: MathNode[] }
  | { type: 'sup'; base?: MathNode[]; content: MathNode[] }
  | { type: 'sub'; content: MathNode[] }
  | { type: 'accent'; kind: 'vec' | 'bar' | 'hat'; content: MathNode[] };

const LATEX_SYMBOLS: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'ϕ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  times: '×',
  div: '÷',
  pm: '±',
  mp: '∓',
  cdot: '·',
  ast: '∗',
  star: '⋆',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  neq: '≠',
  ne: '≠',
  approx: '≈',
  equiv: '≡',
  sim: '∼',
  simeq: '≃',
  propto: '∝',
  infty: '∞',
  sum: '∑',
  prod: '∏',
  int: '∫',
  iint: '∬',
  oint: '∮',
  partial: '∂',
  nabla: '∇',
  forall: '∀',
  exists: '∃',
  nexists: '∄',
  in: '∈',
  notin: '∉',
  ni: '∋',
  subset: '⊂',
  subseteq: '⊆',
  supset: '⊃',
  supseteq: '⊇',
  cup: '∪',
  cap: '∩',
  emptyset: '∅',
  varnothing: '∅',
  rightarrow: '→',
  to: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  implies: '⇒',
  iff: '⇔',
  rightleftharpoons: '⇌',
  longrightarrow: '⟶',
  uparrow: '↑',
  downarrow: '↓',
  therefore: '∴',
  because: '∵',
  angle: '∠',
  triangle: '△',
  perp: '⊥',
  parallel: '∥',
  degree: '°',
  circ: '°',
  prime: '′',
  hbar: 'ℏ',
  ell: 'ℓ',
  Re: 'ℜ',
  Im: 'ℑ',
  aleph: 'ℵ',
  cdots: '⋯',
  ldots: '…',
  vdots: '⋮',
  ddots: '⋱',
  quad: '  ',
  qquad: '    ',
  ',': ' ',
  ';': ' ',
  ':': ' ',
  '%': '%',
  '&': '&',
  $: '$',
  '{': '{',
  '}': '}',
};

export function sanitizeMarkdownUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  // Allow relative paths or anchors
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function readBracedGroup(input: string, startIdx: number): { content: string; nextIdx: number } {
  let idx = startIdx;
  while (idx < input.length && input[idx] === ' ') idx += 1;
  if (idx >= input.length) return { content: '', nextIdx: idx };
  if (input[idx] !== '{') {
    // Single token argument
    if (input[idx] === '\\') {
      const m = input.slice(idx).match(/^\\([a-zA-Z]+|.)/);
      if (m) return { content: m[0], nextIdx: idx + m[0].length };
    }
    return { content: input[idx], nextIdx: idx + 1 };
  }
  let depth = 0;
  let content = '';
  idx += 1;
  depth = 1;
  while (idx < input.length && depth > 0) {
    const ch = input[idx];
    if (ch === '\\' && idx + 1 < input.length) {
      content += ch + input[idx + 1];
      idx += 2;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        idx += 1;
        break;
      }
    }
    content += ch;
    idx += 1;
  }
  return { content, nextIdx: idx };
}

export function parseLatexMath(rawTex: string): MathNode[] {
  const tex = rawTex.trim();
  const nodes: MathNode[] = [];
  let i = 0;
  let textBuf = '';

  const flushText = () => {
    if (textBuf) {
      nodes.push({ type: 'text', value: textBuf });
      textBuf = '';
    }
  };

  while (i < tex.length) {
    const ch = tex[i];
    if (ch === '^' || ch === '_') {
      flushText();
      const group = readBracedGroup(tex, i + 1);
      nodes.push({
        type: ch === '^' ? 'sup' : 'sub',
        content: parseLatexMath(group.content),
      });
      i = group.nextIdx;
      continue;
    }

    if (ch === '\\') {
      const rest = tex.slice(i);
      const cmdMatch = rest.match(/^\\([a-zA-Z]+|[^a-zA-Z\s])/);
      if (!cmdMatch) {
        textBuf += ch;
        i += 1;
        continue;
      }
      const cmd = cmdMatch[1];
      let nextPos = i + cmdMatch[0].length;

      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        flushText();
        const numGrp = readBracedGroup(tex, nextPos);
        const denGrp = readBracedGroup(tex, numGrp.nextIdx);
        nodes.push({
          type: 'frac',
          num: parseLatexMath(numGrp.content),
          den: parseLatexMath(denGrp.content),
        });
        i = denGrp.nextIdx;
        continue;
      }

      if (cmd === 'sqrt') {
        flushText();
        let indexNodes: MathNode[] | undefined;
        let scan = nextPos;
        while (scan < tex.length && tex[scan] === ' ') scan += 1;
        if (tex[scan] === '[') {
          const closeIdx = tex.indexOf(']', scan + 1);
          if (closeIdx !== -1) {
            indexNodes = parseLatexMath(tex.slice(scan + 1, closeIdx));
            scan = closeIdx + 1;
          }
        }
        const radGrp = readBracedGroup(tex, scan);
        nodes.push({
          type: 'sqrt',
          index: indexNodes,
          radicand: parseLatexMath(radGrp.content),
        });
        i = radGrp.nextIdx;
        continue;
      }

      if (cmd === 'vec' || cmd === 'bar' || cmd === 'overline' || cmd === 'hat') {
        flushText();
        const argGrp = readBracedGroup(tex, nextPos);
        nodes.push({
          type: 'accent',
          kind: cmd === 'vec' ? 'vec' : cmd === 'hat' ? 'hat' : 'bar',
          content: parseLatexMath(argGrp.content),
        });
        i = argGrp.nextIdx;
        continue;
      }

      if (
        cmd === 'text' ||
        cmd === 'mathrm' ||
        cmd === 'mathbf' ||
        cmd === 'mathit' ||
        cmd === 'textbf'
      ) {
        flushText();
        const argGrp = readBracedGroup(tex, nextPos);
        nodes.push({ type: 'text', value: argGrp.content });
        i = argGrp.nextIdx;
        continue;
      }

      if (cmd === 'left' || cmd === 'right') {
        while (nextPos < tex.length && tex[nextPos] === ' ') nextPos += 1;
        if (tex[nextPos] === '\\') {
          const delim = tex.slice(nextPos).match(/^\\(\{|\}|[a-zA-Z]+)/);
          if (delim) {
            textBuf += LATEX_SYMBOLS[delim[1]] ?? delim[1];
            i = nextPos + delim[0].length;
            continue;
          }
        } else if (tex[nextPos] && tex[nextPos] !== '.') {
          textBuf += tex[nextPos];
          i = nextPos + 1;
          continue;
        }
        i = nextPos + (tex[nextPos] === '.' ? 1 : 0);
        continue;
      }

      if (cmd === '\\') {
        flushText();
        textBuf += '\n';
        i = nextPos;
        continue;
      }

      const mapped = LATEX_SYMBOLS[cmd];
      if (mapped !== undefined) {
        textBuf += mapped;
        i = nextPos;
        continue;
      }

      // Unknown command fallback: strip backslash cleanly
      textBuf += cmd;
      i = nextPos;
      continue;
    }

    if (ch === '{' || ch === '}') {
      i += 1;
      continue;
    }

    textBuf += ch;
    i += 1;
  }

  flushText();
  return nodes;
}

const KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'break',
  'continue',
  'class',
  'extends',
  'implements',
  'interface',
  'type',
  'import',
  'from',
  'export',
  'default',
  'async',
  'await',
  'try',
  'catch',
  'finally',
  'throw',
  'new',
  'this',
  'true',
  'false',
  'null',
  'undefined',
  'def',
  'elif',
  'pass',
  'lambda',
  'with',
  'as',
  'in',
  'not',
  'and',
  'or',
  'None',
  'True',
  'False',
  'SELECT',
  'FROM',
  'WHERE',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE',
  'JOIN',
  'ON',
  'GROUP',
  'BY',
  'ORDER',
  'CREATE',
  'TABLE',
  'public',
  'private',
  'static',
  'void',
  'int',
  'float',
  'double',
  'char',
  'boolean',
  'String',
  'struct',
  'include',
]);

export function tokenizeCodeLine(line: string, language = ''): CodeToken[] {
  const tokens: CodeToken[] = [];
  const lowerLang = language.toLowerCase();
  const isPythonOrShell = lowerLang === 'python' || lowerLang === 'py' || lowerLang === 'bash' || lowerLang === 'sh';
  const isSql = lowerLang === 'sql';

  let i = 0;
  while (i < line.length) {
    const rest = line.slice(i);

    // Line comments
    if (
      (!isPythonOrShell && rest.startsWith('//')) ||
      (isPythonOrShell && rest.startsWith('#')) ||
      (isSql && rest.startsWith('--'))
    ) {
      tokens.push({ kind: 'comment', value: rest });
      break;
    }

    // Strings
    if (line[i] === '"' || line[i] === "'" || line[i] === '`') {
      const quote = line[i];
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      tokens.push({ kind: 'string', value: line.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    const numMatch = rest.match(/^\b\d+(?:\.\d+)?\b/);
    if (numMatch) {
      tokens.push({ kind: 'number', value: numMatch[0] });
      i += numMatch[0].length;
      continue;
    }

    // Identifiers / Keywords / Function calls
    const idMatch = rest.match(/^[A-Za-z_$][A-Za-z0-9_$]*/);
    if (idMatch) {
      const word = idMatch[0];
      const nextChar = line[i + word.length];
      if (KEYWORDS.has(word) || (isSql && KEYWORDS.has(word.toUpperCase()))) {
        tokens.push({ kind: 'keyword', value: word });
      } else if (nextChar === '(') {
        tokens.push({ kind: 'function', value: word });
      } else {
        tokens.push({ kind: 'plain', value: word });
      }
      i += word.length;
      continue;
    }

    // Operators
    const opMatch = rest.match(/^(?:===|!==|==|!=|<=|>=|=>|&&|\|\||[+\-*/%=<>!&|^~?:]+)/);
    if (opMatch) {
      tokens.push({ kind: 'operator', value: opMatch[0] });
      i += opMatch[0].length;
      continue;
    }

    // Plain character / whitespace run
    const plainMatch = rest.match(/^[^\w"'`/\-#+\-*/%=<>!&|^~?:]+|./);
    const val = plainMatch ? plainMatch[0] : line[i];
    tokens.push({ kind: 'plain', value: val });
    i += val.length;
  }

  return tokens;
}

export function parseInlineMarkdown(text: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;
  let plainBuf = '';

  const flushPlain = () => {
    if (plainBuf) {
      nodes.push({ type: 'text', text: plainBuf });
      plainBuf = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Backslash escapes for Markdown symbols
    if (ch === '\\' && i + 1 < text.length) {
      const next = text[i + 1];
      if ('\\`*_{}[]()#+-.!$|~^'.includes(next)) {
        // Check \(...\) inline LaTeX first
        if (next === '(') {
          const endIdx = text.indexOf('\\)', i + 2);
          if (endIdx !== -1) {
            flushPlain();
            nodes.push({ type: 'math', tex: text.slice(i + 2, endIdx) });
            i = endIdx + 2;
            continue;
          }
        }
        plainBuf += next;
        i += 2;
        continue;
      }
    }

    // Inline code `...`
    if (ch === '`') {
      const closeIdx = text.indexOf('`', i + 1);
      if (closeIdx !== -1) {
        flushPlain();
        nodes.push({ type: 'code', code: text.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Inline LaTeX $...$
    if (ch === '$' && text[i + 1] !== '$') {
      // Avoid matching currency like "$50 and $100" across unrelated text
      const closeIdx = text.indexOf('$', i + 1);
      if (closeIdx !== -1 && closeIdx > i + 1) {
        const candidate = text.slice(i + 1, closeIdx);
        const looksLikeCurrency = /^\d[\d,]*(\.\d+)?\s/.test(candidate);
        if (!looksLikeCurrency && !candidate.includes('\n')) {
          flushPlain();
          nodes.push({ type: 'math', tex: candidate });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    // Safe <sup>...</sup> and <sub>...</sub> HTML tags
    if (ch === '<') {
      const supMatch = text.slice(i).match(/^<sup>([\s\S]*?)<\/sup>/i);
      if (supMatch) {
        flushPlain();
        nodes.push({ type: 'sup', children: parseInlineMarkdown(supMatch[1]) });
        i += supMatch[0].length;
        continue;
      }
      const subMatch = text.slice(i).match(/^<sub>([\s\S]*?)<\/sub>/i);
      if (subMatch) {
        flushPlain();
        nodes.push({ type: 'sub', children: parseInlineMarkdown(subMatch[1]) });
        i += subMatch[0].length;
        continue;
      }
    }

    // Links [label](url)
    if (ch === '[') {
      const linkMatch = text.slice(i).match(/^\[([^\]]+)\]\(([^)\s]+)\)/);
      if (linkMatch) {
        const safeHref = sanitizeMarkdownUrl(linkMatch[2]);
        flushPlain();
        if (safeHref) {
          nodes.push({
            type: 'link',
            label: parseInlineMarkdown(linkMatch[1]),
            href: safeHref,
          });
        } else {
          nodes.push({ type: 'text', text: linkMatch[1] });
        }
        i += linkMatch[0].length;
        continue;
      }
    }

    // Bold + Italic ***...*** or ___...___
    if (text.startsWith('***', i) || text.startsWith('___', i)) {
      const marker = text.slice(i, i + 3);
      const closeIdx = text.indexOf(marker, i + 3);
      if (closeIdx !== -1 && closeIdx > i + 3) {
        flushPlain();
        nodes.push({
          type: 'boldItalic',
          children: parseInlineMarkdown(text.slice(i + 3, closeIdx)),
        });
        i = closeIdx + 3;
        continue;
      }
    }

    // Bold **...** or __...__
    if (text.startsWith('**', i) || text.startsWith('__', i)) {
      const marker = text.slice(i, i + 2);
      const closeIdx = text.indexOf(marker, i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        nodes.push({
          type: 'bold',
          children: parseInlineMarkdown(text.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Highlight ==...==
    if (text.startsWith('==', i)) {
      const closeIdx = text.indexOf('==', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        nodes.push({
          type: 'highlight',
          children: parseInlineMarkdown(text.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Strikethrough ~~...~~
    if (text.startsWith('~~', i)) {
      const closeIdx = text.indexOf('~~', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2) {
        flushPlain();
        nodes.push({
          type: 'strike',
          children: parseInlineMarkdown(text.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Superscript ^sup^ (single-line, no leading space)
    if (ch === '^' && text[i + 1] && text[i + 1] !== ' ') {
      const closeIdx = text.indexOf('^', i + 1);
      if (closeIdx !== -1 && closeIdx > i + 1 && closeIdx - i <= 24) {
        flushPlain();
        nodes.push({
          type: 'sup',
          children: parseInlineMarkdown(text.slice(i + 1, closeIdx)),
        });
        i = closeIdx + 1;
        continue;
      }
    }

    // Italic *...* or _..._ (avoid splitting intra-word underscores like snake_case_name)
    if (ch === '*' || ch === '_') {
      const prevChar = i > 0 ? text[i - 1] : '';
      const nextChar = text[i + 1] || '';
      const isUnderscoreInsideWord = ch === '_' && /[A-Za-z0-9]/.test(prevChar);
      if (!isUnderscoreInsideWord && nextChar && nextChar !== ' ' && nextChar !== ch) {
        let searchFrom = i + 1;
        let foundClose = -1;
        while (searchFrom < text.length) {
          const idx = text.indexOf(ch, searchFrom);
          if (idx === -1) break;
          // Ensure closing delimiter is not preceded by space and if underscore not followed by alphanumeric
          const beforeClose = text[idx - 1];
          const afterClose = text[idx + 1] || '';
          const validBoundary = ch === '*' || !/[A-Za-z0-9]/.test(afterClose);
          if (beforeClose !== ' ' && beforeClose !== '\\' && validBoundary) {
            foundClose = idx;
            break;
          }
          searchFrom = idx + 1;
        }
        if (foundClose !== -1 && foundClose > i + 1) {
          flushPlain();
          nodes.push({
            type: 'italic',
            children: parseInlineMarkdown(text.slice(i + 1, foundClose)),
          });
          i = foundClose + 1;
          continue;
        }
      }
    }

    plainBuf += ch;
    i += 1;
  }

  flushPlain();
  return nodes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let current = '';
  let i = 0;
  while (i < trimmed.length) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 2;
      continue;
    }
    if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
      i += 1;
      continue;
    }
    current += trimmed[i];
    i += 1;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseTableAlignments(line: string): Array<'left' | 'center' | 'right'> {
  return splitTableRow(line).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function detectCalloutHeader(text: string): { tone: CalloutTone; title: string; stripped: string } | null {
  const bracketMatch = text.match(/^\[!(NOTE|IMPORTANT|TIP|WARNING|CAUTION)\]\s*/i);
  if (bracketMatch) {
    const tag = bracketMatch[1].toUpperCase();
    const tone: CalloutTone =
      tag === 'WARNING' || tag === 'CAUTION'
        ? 'warning'
        : tag === 'IMPORTANT'
        ? 'important'
        : tag === 'TIP'
        ? 'tip'
        : 'info';
    return {
      tone,
      title: tag.charAt(0) + tag.slice(1).toLowerCase(),
      stripped: text.slice(bracketMatch[0].length),
    };
  }

  const labelMatch = text.match(
    /^\*\*(Important|Key Point|Note|Warning|Definition|Formula|Tip|महत्वपूर्ण|नोट|सावधानी|परिभाषा):?\*\*:?\s*/i
  );
  if (labelMatch) {
    const lbl = labelMatch[1];
    const lower = lbl.toLowerCase();
    const tone: CalloutTone =
      lower.includes('warn') || lower.includes('सावधानी')
        ? 'warning'
        : lower.includes('important') || lower.includes('key') || lower.includes('महत्वपूर्ण')
        ? 'important'
        : lower.includes('tip')
        ? 'tip'
        : 'info';
    return {
      tone,
      title: lbl,
      stripped: text.slice(labelMatch[0].length),
    };
  }
  return null;
}

function parseListBlock(
  lines: string[],
  startIdx: number,
  baseIndent: number
): { block: Extract<MarkdownBlockNode, { type: 'list' }>; nextIdx: number } {
  const firstMatch = lines[startIdx].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
  const ordered = firstMatch ? /^\d/.test(firstMatch[2]) : false;
  const start = ordered && firstMatch ? Number.parseInt(firstMatch[2], 10) : undefined;
  const items: ListItemNode[] = [];
  let idx = startIdx;

  while (idx < lines.length) {
    const line = lines[idx];
    if (!line.trim()) {
      // Blank line ends list unless next non-blank line continues same list level
      if (idx + 1 < lines.length && lines[idx + 1].match(/^(\s*)([-*+]|\d+[.)])\s+/)) {
        const nextIndent = (lines[idx + 1].match(/^(\s*)/)?.[1] || '').length;
        if (nextIndent >= baseIndent) {
          idx += 1;
          continue;
        }
      }
      break;
    }

    const itemMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (!itemMatch) {
      // Continuation indented text for current item
      const contMatch = line.match(/^(\s+)(.*)$/);
      if (contMatch && contMatch[1].length > baseIndent && items.length > 0) {
        const prevItem = items[items.length - 1];
        prevItem.children = parseInlineMarkdown(
          `${inlineNodesToPlainText(prevItem.children)} ${contMatch[2].trim()}`
        );
        idx += 1;
        continue;
      }
      break;
    }

    const indent = itemMatch[1].length;
    const isItemOrdered = /^\d/.test(itemMatch[2]);

    if (indent < baseIndent) {
      break;
    }
    if (indent > baseIndent) {
      if (items.length > 0) {
        const nested = parseListBlock(lines, idx, indent);
        items[items.length - 1].subLists.push(nested.block);
        idx = nested.nextIdx;
        continue;
      }
    }
    if (indent === baseIndent && isItemOrdered !== ordered) {
      break;
    }

    items.push({
      children: parseInlineMarkdown(itemMatch[3]),
      subLists: [],
    });
    idx += 1;
  }

  return {
    block: { type: 'list', ordered, start, items },
    nextIdx: idx,
  };
}

export function inlineNodesToPlainText(nodes: InlineNode[]): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case 'text':
          return n.text;
        case 'code':
          return n.code;
        case 'math':
          return `$${n.tex}$`;
        case 'link':
          return inlineNodesToPlainText(n.label);
        default:
          return inlineNodesToPlainText(n.children);
      }
    })
    .join('');
}

export function parseMarkdownBlocks(rawMarkdown: string): MarkdownBlockNode[] {
  const normalized = rawMarkdown.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code blocks ```lang ... ```
    const fenceMatch = trimmed.match(/^```([A-Za-z0-9_+-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || 'text';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // consume closing ```
      blocks.push({ type: 'code', language: lang, code: codeLines.join('\n') });
      continue;
    }

    // Block Math $$...$$ or \[...\]
    if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) {
      const isDollar = trimmed.startsWith('$$');
      const endDelim = isDollar ? '$$' : '\\]';
      const afterStart = trimmed.slice(2).trim();
      if (afterStart.endsWith(endDelim) && afterStart.length > 2) {
        blocks.push({
          type: 'mathBlock',
          tex: afterStart.slice(0, -endDelim.length).trim(),
        });
        i += 1;
        continue;
      }
      const mathLines: string[] = afterStart ? [afterStart] : [];
      i += 1;
      while (i < lines.length) {
        const curTrim = lines[i].trim();
        if (curTrim.endsWith(endDelim)) {
          const inner = curTrim.slice(0, -endDelim.length).trim();
          if (inner) mathLines.push(inner);
          i += 1;
          break;
        }
        mathLines.push(lines[i]);
        i += 1;
      }
      blocks.push({ type: 'mathBlock', tex: mathLines.join('\n').trim() });
      continue;
    }

    // Horizontal Rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Headings # / ## / ### (treat ####+ gracefully as H3)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      blocks.push({
        type: 'heading',
        level,
        children: parseInlineMarkdown(headingMatch[2].replace(/\s+#+$/, '')),
      });
      i += 1;
      continue;
    }

    // GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headerCells = splitTableRow(trimmed).map((c) => parseInlineMarkdown(c));
      const alignments = parseTableAlignments(lines[i + 1]);
      const rows: InlineNode[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|') && !lines[i].trim().startsWith('```')) {
        const rowCells = splitTableRow(lines[i]).map((c) => parseInlineMarkdown(c));
        rows.push(rowCells);
        i += 1;
      }
      blocks.push({
        type: 'table',
        headers: headerCells,
        alignments,
        rows,
      });
      continue;
    }

    // Blockquote / Callout
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      let joined = quoteLines.join('\n').trim();
      const callout = detectCalloutHeader(joined);
      if (callout) {
        joined = callout.stripped.trim();
      }
      blocks.push({
        type: 'blockquote',
        blocks: parseMarkdownBlocks(joined || quoteLines.join('\n')),
        calloutTone: callout?.tone,
        calloutTitle: callout?.title,
      });
      continue;
    }

    // Lists (-, *, +, or 1.)
    const listMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+/);
    if (listMatch) {
      const parsedList = parseListBlock(lines, i, listMatch[1].length);
      blocks.push(parsedList.block);
      i = parsedList.nextIdx;
      continue;
    }

    // Paragraph (consume consecutive non-block lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (!curTrim) break;
      if (
        /^```/.test(curTrim) ||
        /^\$\$|^\\\[/.test(curTrim) ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(curTrim) ||
        /^#{1,6}\s+/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^(\s*)([-*+]|\d+[.)])\s+/.test(cur) ||
        (curTrim.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(curTrim);
      i += 1;
    }

    if (paraLines.length > 0) {
      blocks.push({
        type: 'paragraph',
        children: parseInlineMarkdown(paraLines.join(' ')),
      });
    } else {
      i += 1;
    }
  }

  return blocks;
}
