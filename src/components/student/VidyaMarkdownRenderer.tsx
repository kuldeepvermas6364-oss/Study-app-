import { AlertTriangle, Check, Copy, ExternalLink, Info, Lightbulb, Sparkles } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  inlineNodesToPlainText,
  parseLatexMath,
  parseMarkdownBlocks,
  tokenizeCodeLine,
  type CalloutTone,
  type CodeTokenKind,
  type InlineNode,
  type ListItemNode,
  type MarkdownBlockNode,
  type MathNode,
} from '../../shared/domain/markdownAst.ts';

interface VidyaMarkdownRendererProps {
  markdown: string;
  compact?: boolean;
  isHindi?: boolean;
  onAskAboutSelection?: (selectedText: string) => void;
}

const CODE_TOKEN_CLASS: Record<CodeTokenKind, string> = {
  plain: 'text-slate-100',
  keyword: 'text-sky-300 font-medium',
  string: 'text-emerald-300',
  number: 'text-amber-300',
  comment: 'text-slate-400 italic',
  operator: 'text-cyan-200',
  function: 'text-indigo-300',
};

function renderMathNodes(nodes: MathNode[], keyPrefix: string): ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <span key={key}>{node.value}</span>;
      case 'sup':
        return (
          <sup key={key} className="text-[0.72em] leading-none align-super font-medium ml-px">
            {renderMathNodes(node.content, key)}
          </sup>
        );
      case 'sub':
        return (
          <sub key={key} className="text-[0.72em] leading-none align-sub font-medium ml-px">
            {renderMathNodes(node.content, key)}
          </sub>
        );
      case 'frac':
        return (
          <span
            key={key}
            className="inline-flex flex-col items-center align-middle mx-1 px-0.5 text-[0.88em] leading-tight"
          >
            <span className="border-b border-current px-1 pb-0.5 text-center">
              {renderMathNodes(node.num, `${key}-n`)}
            </span>
            <span className="px-1 pt-0.5 text-center">
              {renderMathNodes(node.den, `${key}-d`)}
            </span>
          </span>
        );
      case 'sqrt':
        return (
          <span key={key} className="inline-flex items-baseline mx-0.5">
            {node.index && (
              <sup className="text-[0.65em] mr-0.5 leading-none">
                {renderMathNodes(node.index, `${key}-i`)}
              </sup>
            )}
            <span aria-hidden="true" className="font-semibold">
              √
            </span>
            <span className="border-t border-current px-0.5">
              {renderMathNodes(node.radicand, `${key}-r`)}
            </span>
          </span>
        );
      case 'accent':
        return (
          <span key={key} className="relative inline-flex flex-col items-center mx-0.5">
            <span aria-hidden="true" className="text-[0.65em] leading-none -mb-0.5">
              {node.kind === 'vec' ? '→' : node.kind === 'hat' ? '^' : '¯'}
            </span>
            <span>{renderMathNodes(node.content, `${key}-a`)}</span>
          </span>
        );
    }
  });
}

function MathSpan({ tex, block = false }: { tex: string; block?: boolean }) {
  const mathNodes = useMemo(() => parseLatexMath(tex), [tex]);

  if (block) {
    return (
      <div
        role="math"
        aria-label={tex}
        className="my-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-900/80 px-4 py-3 text-center"
      >
        <div className="inline-block font-mono text-sm sm:text-base text-slate-900 dark:text-slate-100 whitespace-nowrap">
          {renderMathNodes(mathNodes, 'mb')}
        </div>
      </div>
    );
  }

  return (
    <span
      role="math"
      aria-label={tex}
      className="inline-block px-1 py-0.5 mx-0.5 rounded bg-slate-100/90 dark:bg-slate-800/80 font-mono text-[0.92em] text-slate-900 dark:text-slate-100 align-baseline"
    >
      {renderMathNodes(mathNodes, 'mi')}
    </span>
  );
}

function renderInlineNodes(nodes: InlineNode[], keyPrefix: string): ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.text}</Fragment>;
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-slate-950 dark:text-white">
            {renderInlineNodes(node.children, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic text-slate-800 dark:text-slate-200">
            {renderInlineNodes(node.children, key)}
          </em>
        );
      case 'boldItalic':
        return (
          <strong key={key} className="font-semibold italic text-slate-950 dark:text-white">
            {renderInlineNodes(node.children, key)}
          </strong>
        );
      case 'strike':
        return (
          <del key={key} className="line-through text-slate-500 dark:text-slate-400">
            {renderInlineNodes(node.children, key)}
          </del>
        );
      case 'highlight':
        return (
          <mark
            key={key}
            className="px-1 py-0.5 rounded bg-amber-100 text-amber-950 dark:bg-amber-900/50 dark:text-amber-100 font-medium"
          >
            {renderInlineNodes(node.children, key)}
          </mark>
        );
      case 'code':
        return (
          <code
            key={key}
            className="px-1.5 py-0.5 mx-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[0.86em] text-indigo-800 dark:text-indigo-200 break-words"
          >
            {node.code}
          </code>
        );
      case 'math':
        return <MathSpan key={key} tex={node.tex} />;
      case 'sup':
        return (
          <sup key={key} className="text-[0.75em] align-super font-medium">
            {renderInlineNodes(node.children, key)}
          </sup>
        );
      case 'sub':
        return (
          <sub key={key} className="text-[0.75em] align-sub font-medium">
            {renderInlineNodes(node.children, key)}
          </sub>
        );
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-blue-700 dark:text-blue-400 underline underline-offset-2 hover:text-blue-800 dark:hover:text-blue-300"
          >
            <span>{renderInlineNodes(node.label, key)}</span>
            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
          </a>
        );
    }
  });
}

function CodeBlockView({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const lines = useMemo(() => code.split('\n'), [code]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-slate-800 bg-[var(--vidya-code-bg)] text-[var(--vidya-code-text)] shadow-sm">
      <div className="flex items-center justify-between px-3.5 py-2 bg-slate-900/90 border-b border-slate-800 text-[11px] font-mono text-slate-300">
        <span className="uppercase tracking-wider">{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopyCode()}
          aria-label={`Copy ${language || 'code'} snippet`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copy Code</span>
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto p-3.5 text-xs sm:text-[13px] font-mono leading-relaxed select-text">
        <pre className="m-0">
          <code>
            {lines.map((ln, lineIdx) => {
              const tokens = tokenizeCodeLine(ln, language);
              return (
                <div key={lineIdx} className="min-h-[1.35em]">
                  {tokens.length === 0
                    ? ' '
                    : tokens.map((tok, tokIdx) => (
                        <span key={tokIdx} className={CODE_TOKEN_CLASS[tok.kind]}>
                          {tok.value}
                        </span>
                      ))}
                </div>
              );
            })}
          </code>
        </pre>
      </div>
    </div>
  );
}

function getCalloutStyles(tone?: CalloutTone) {
  switch (tone) {
    case 'important':
      return {
        box: 'border-indigo-300 dark:border-indigo-800 bg-indigo-50/75 dark:bg-indigo-950/35 text-indigo-950 dark:text-indigo-100',
        title: 'text-indigo-800 dark:text-indigo-300',
        Icon: Sparkles,
      };
    case 'warning':
      return {
        box: 'border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/35 text-amber-950 dark:text-amber-100',
        title: 'text-amber-800 dark:text-amber-300',
        Icon: AlertTriangle,
      };
    case 'tip':
      return {
        box: 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-950 dark:text-emerald-100',
        title: 'text-emerald-800 dark:text-emerald-300',
        Icon: Lightbulb,
      };
    case 'info':
      return {
        box: 'border-sky-300 dark:border-sky-800 bg-sky-50/75 dark:bg-sky-950/35 text-sky-950 dark:text-sky-100',
        title: 'text-sky-800 dark:text-sky-300',
        Icon: Info,
      };
    default:
      return {
        box: 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-slate-800 dark:text-slate-200',
        title: 'text-slate-700 dark:text-slate-300',
        Icon: Info,
      };
  }
}

function RenderList({ list, keyPrefix }: { list: Extract<MarkdownBlockNode, { type: 'list' }>; keyPrefix: string }) {
  const Tag = list.ordered ? 'ol' : 'ul';
  return (
    <Tag
      start={list.ordered ? list.start : undefined}
      className={`my-2.5 pl-5 space-y-1.5 ${
        list.ordered ? 'list-decimal marker:font-semibold marker:text-slate-600 dark:marker:text-slate-400' : 'list-disc marker:text-blue-600 dark:marker:text-blue-400'
      }`}
    >
      {list.items.map((item: ListItemNode, idx: number) => {
        const key = `${keyPrefix}-li-${idx}`;
        return (
          <li key={key} className="leading-relaxed">
            <span>{renderInlineNodes(item.children, key)}</span>
            {item.subLists.map((sub, subIdx) => (
              <RenderList key={`${key}-sub-${subIdx}`} list={sub} keyPrefix={`${key}-sub-${subIdx}`} />
            ))}
          </li>
        );
      })}
    </Tag>
  );
}

function CopyableParagraph({
  children,
  plainText,
  compact,
}: {
  children: ReactNode;
  plainText: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(plainText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="group relative my-2">
      <p className={`${compact ? 'text-xs sm:text-[13px]' : 'text-sm sm:text-[15px]'} leading-relaxed text-[var(--vidya-text)]`}>
        {children}
      </p>
      {plainText.length > 24 && !compact && (
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label="Copy paragraph"
          title="Copy paragraph"
          className="hidden sm:inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity absolute -right-1 -top-1 px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 text-[10px] font-medium text-slate-600 dark:text-slate-300 shadow-xs cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      )}
    </div>
  );
}

export function VidyaMarkdownRenderer({
  markdown,
  compact = false,
  isHindi = false,
  onAskAboutSelection,
}: VidyaMarkdownRendererProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [selectedSnippet, setSelectedSnippet] = useState('');
  const [selectionCopied, setSelectionCopied] = useState(false);

  const blocks = useMemo(() => parseMarkdownBlocks(markdown), [markdown]);

  useEffect(() => {
    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !containerRef.current) {
        setSelectedSnippet('');
        return;
      }
      const anchor = sel.anchorNode;
      const focus = sel.focusNode;
      if (
        anchor &&
        focus &&
        containerRef.current.contains(anchor) &&
        containerRef.current.contains(focus)
      ) {
        const text = sel.toString().trim();
        setSelectedSnippet(text.length >= 3 ? text.slice(0, 600) : '');
      } else {
        setSelectedSnippet('');
      }
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, []);

  const handleCopySelection = async () => {
    if (!selectedSnippet) return;
    try {
      await navigator.clipboard.writeText(selectedSnippet);
      setSelectionCopied(true);
      window.setTimeout(() => setSelectionCopied(false), 1600);
    } catch {
      // Ignore
    }
  };

  const renderBlock = (block: MarkdownBlockNode, idx: number, prefix: string): ReactNode => {
    const key = `${prefix}-${idx}`;
    switch (block.type) {
      case 'heading': {
        if (block.level === 1) {
          return (
            <h1
              key={key}
              className={`font-display font-bold text-slate-950 dark:text-white tracking-tight ${
                compact ? 'text-sm mt-2.5 mb-1.5' : 'text-lg sm:text-xl mt-4 mb-2 pb-1 border-b border-slate-200 dark:border-slate-800'
              }`}
            >
              {renderInlineNodes(block.children, key)}
            </h1>
          );
        }
        if (block.level === 2) {
          return (
            <h2
              key={key}
              className={`font-display font-bold text-slate-900 dark:text-slate-50 ${
                compact ? 'text-[13px] mt-2 mb-1' : 'text-base sm:text-lg mt-3.5 mb-1.5'
              }`}
            >
              {renderInlineNodes(block.children, key)}
            </h2>
          );
        }
        return (
          <h3
            key={key}
            className={`font-display font-semibold text-slate-900 dark:text-slate-100 ${
              compact ? 'text-xs mt-2 mb-1' : 'text-sm sm:text-base mt-3 mb-1'
            }`}
          >
            {renderInlineNodes(block.children, key)}
          </h3>
        );
      }

      case 'paragraph':
        return (
          <CopyableParagraph
            key={key}
            compact={compact}
            plainText={inlineNodesToPlainText(block.children)}
          >
            {renderInlineNodes(block.children, key)}
          </CopyableParagraph>
        );

      case 'code':
        return <CodeBlockView key={key} language={block.language} code={block.code} />;

      case 'mathBlock':
        return <MathSpan key={key} tex={block.tex} block />;

      case 'hr':
        return <hr key={key} className="my-4 border-t border-slate-200 dark:border-slate-800" />;

      case 'blockquote': {
        const style = getCalloutStyles(block.calloutTone);
        const CalloutIcon = style.Icon;
        return (
          <blockquote
            key={key}
            className={`my-3 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm ${style.box}`}
          >
            {block.calloutTitle && (
              <div className={`flex items-center gap-1.5 font-bold text-xs uppercase tracking-wide mb-1 ${style.title}`}>
                <CalloutIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{block.calloutTitle}</span>
              </div>
            )}
            <div>{block.blocks.map((inner, innerIdx) => renderBlock(inner, innerIdx, `${key}-bq`))}</div>
          </blockquote>
        );
      }

      case 'list':
        return <RenderList key={key} list={block} keyPrefix={key} />;

      case 'table':
        return (
          <div
            key={key}
            className="my-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-950"
          >
            <table className="min-w-full border-collapse text-left text-xs sm:text-sm">
              <thead className="bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  {block.headers.map((headerCells, colIdx) => {
                    const align = block.alignments[colIdx] || 'left';
                    return (
                      <th
                        key={`${key}-th-${colIdx}`}
                        className={`px-3 py-2 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap ${
                          align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left'
                        }`}
                      >
                        {renderInlineNodes(headerCells, `${key}-th-${colIdx}`)}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {block.rows.map((row, rIdx) => (
                  <tr
                    key={`${key}-tr-${rIdx}`}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-900/50 transition-colors"
                  >
                    {row.map((cellNodes, cIdx) => {
                      const align = block.alignments[cIdx] || 'left';
                      return (
                        <td
                          key={`${key}-td-${rIdx}-${cIdx}`}
                          className={`px-3 py-2 text-slate-800 dark:text-slate-200 align-top ${
                            align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left'
                          }`}
                        >
                          {renderInlineNodes(cellNodes, `${key}-td-${rIdx}-${cIdx}`)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  };

  return (
    <div
      ref={containerRef}
      lang={isHindi ? 'hi' : undefined}
      className={`select-text reading-prose max-w-none text-slate-800 dark:text-slate-200 ${
        isHindi ? 'devanagari-safe' : ''
      }`}
    >
      {selectedSnippet && (
        <div
          role="region"
          aria-label="Selected text actions"
          className="mb-2 inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/90 dark:bg-blue-950/60 px-2.5 py-1.5 text-xs shadow-xs"
        >
          <span className="text-[11px] font-medium text-blue-900 dark:text-blue-200">
            Selected ({selectedSnippet.length} chars)
          </span>
          <button
            type="button"
            onClick={() => void handleCopySelection()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-700 text-slate-800 dark:text-slate-100 font-semibold cursor-pointer"
          >
            {selectionCopied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            <span>{selectionCopied ? 'Copied' : 'Copy Selection'}</span>
          </button>
          {onAskAboutSelection && (
            <button
              type="button"
              onClick={() => {
                onAskAboutSelection(selectedSnippet);
                setSelectedSnippet('');
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-700 text-white font-semibold cursor-pointer"
            >
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              <span>Explain Selection</span>
            </button>
          )}
        </div>
      )}

      {blocks.map((block, idx) => renderBlock(block, idx, 'md'))}
    </div>
  );
}
