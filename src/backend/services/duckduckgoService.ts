/**
 * Server-Side DuckDuckGo Web Search Service (Zero API Key Required)
 *
 * Provides live web grounding for Vidya AI Study Assistant and Admin MCQ Generation:
 * 1. Tries DuckDuckGo HTML Search (`html.duckduckgo.com/html/`) when unchallenged.
 * 2. Automatically falls back to DuckDuckGo Instant Answer JSON API (`api.duckduckgo.com`)
 *    with smart academic topic simplification (works cleanly even from cloud/Vercel IPs).
 * 3. Falls back to open Wikipedia Search snippets if a niche syllabus query yields no Instant Answer.
 */

export interface DuckDuckGoSearchResult {
  title: string;
  url: string;
  snippet: string;
  source: 'duckduckgo_web' | 'duckduckgo_instant' | 'wikipedia_fallback';
}

export type DuckDuckGoEngine =
  | 'duckduckgo-html'
  | 'duckduckgo-instant-api'
  | 'wikipedia-fallback'
  | 'none';

export interface DuckDuckGoSearchResponse {
  ok: boolean;
  query: string;
  effectiveQuery: string;
  results: DuckDuckGoSearchResult[];
  sourceEngine: DuckDuckGoEngine;
  latencyMs: number;
  message: string;
}

export interface DuckDuckGoStatus {
  configured: boolean;
  enabled: boolean;
  engine: string;
  requiresApiKey: boolean;
}

export interface DuckDuckGoConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  resultCount: number;
  sampleTitle?: string;
  sourceEngine: DuckDuckGoEngine;
  message: string;
}

const DEFAULT_TIMEOUT_MS = 7_000;

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const TRIVIAL_CHAT_GREETINGS = new Set([
  'hi',
  'hello',
  'hey',
  'namaste',
  'thanks',
  'thank you',
  'ok',
  'okay',
  'bye',
  'good morning',
  'good evening',
]);

const QUERY_NOISE_WORDS = new Set([
  'cbse',
  'ncert',
  'icse',
  'rbse',
  'bseb',
  'up',
  'board',
  'class',
  '10',
  '10th',
  '12',
  '12th',
  'chapter',
  'ch',
  'mcq',
  'mcqs',
  'multiple',
  'choice',
  'question',
  'questions',
  'pyq',
  'pyqs',
  'notes',
  'note',
  'summary',
  'explain',
  'explanation',
  'define',
  'definition',
  'what',
  'is',
  'are',
  'the',
  'of',
  'in',
  'for',
  'with',
  'formula',
  'derivation',
  'hindi',
  'english',
  'medium',
  'numerical',
  'numericals',
]);

export function decodeHtmlEntities(raw: string): string {
  if (!raw) return '';
  const withoutTags = raw.replace(/<[^>]+>/g, ' ');
  return withoutTags
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractDuckDuckGoTargetUrl(rawHref: string): string {
  const trimmed = decodeHtmlEntities(rawHref).trim();
  if (!trimmed) return '';

  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(
      normalized.startsWith('http') ? normalized : `https://duckduckgo.com${normalized.startsWith('/') ? '' : '/'}${normalized}`
    );
    const uddg = parsed.searchParams.get('uddg');
    if (uddg && (uddg.startsWith('https://') || uddg.startsWith('http://'))) {
      return uddg;
    }
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      !parsed.hostname.endsWith('duckduckgo.com')
    ) {
      return parsed.toString();
    }
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Ignore malformed href
  }
  return '';
}

export function parseDuckDuckGoHtmlResults(html: string, maxResults = 6): DuckDuckGoSearchResult[] {
  if (!html || html.includes('anomaly-modal')) return [];
  const cap = Math.max(1, Math.min(12, maxResults));
  const results: DuckDuckGoSearchResult[] = [];
  const seenUrls = new Set<string>();

  // Match DuckDuckGo HTML endpoint (<a class="result__a" href="...">Title</a> ... <a class="result__snippet"...>Snippet</a>)
  const htmlLinkRegex =
    /<a[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const htmlAnchors: Array<{ url: string; title: string; index: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = htmlLinkRegex.exec(html)) !== null) {
    const url = extractDuckDuckGoTargetUrl(match[1]);
    const title = decodeHtmlEntities(match[2]);
    if (url && title) {
      htmlAnchors.push({ url, title, index: match.index });
    }
  }

  for (let i = 0; i < htmlAnchors.length && results.length < cap; i += 1) {
    const cur = htmlAnchors[i];
    if (seenUrls.has(cur.url)) continue;
    const nextIdx = htmlAnchors[i + 1]?.index ?? cur.index + 2500;
    const slice = html.slice(cur.index, Math.min(nextIdx, cur.index + 2500));
    const snippetMatch = slice.match(
      /class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|span)>/i
    );
    const snippet = snippetMatch ? decodeHtmlEntities(snippetMatch[1]) : '';
    seenUrls.add(cur.url);
    results.push({
      title: cur.title,
      url: cur.url,
      snippet: snippet || cur.title,
      source: 'duckduckgo_web',
    });
  }

  if (results.length > 0) {
    return results;
  }

  // Match DuckDuckGo Lite endpoint (<a ... class="result-link" href="...">Title</a> ... class="result-snippet">Snippet)
  const liteLinkRegex =
    /<a[^>]*class=["'][^"']*result-link[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const liteAnchors: Array<{ url: string; title: string; index: number }> = [];
  while ((match = liteLinkRegex.exec(html)) !== null) {
    const url = extractDuckDuckGoTargetUrl(match[1]);
    const title = decodeHtmlEntities(match[2]);
    if (url && title) {
      liteAnchors.push({ url, title, index: match.index });
    }
  }

  for (let i = 0; i < liteAnchors.length && results.length < cap; i += 1) {
    const cur = liteAnchors[i];
    if (seenUrls.has(cur.url)) continue;
    const nextIdx = liteAnchors[i + 1]?.index ?? cur.index + 2500;
    const slice = html.slice(cur.index, Math.min(nextIdx, cur.index + 2500));
    const snippetMatch = slice.match(
      /class=["'][^"']*result-snippet[^"']*["'][^>]*>([\s\S]*?)<\/td>/i
    );
    const snippet = snippetMatch ? decodeHtmlEntities(snippetMatch[1]) : '';
    seenUrls.add(cur.url);
    results.push({
      title: cur.title,
      url: cur.url,
      snippet: snippet || cur.title,
      source: 'duckduckgo_web',
    });
  }

  return results;
}

export function parseDuckDuckGoInstantJson(
  json: Record<string, unknown>,
  maxResults = 6
): DuckDuckGoSearchResult[] {
  const cap = Math.max(1, Math.min(12, maxResults));
  const results: DuckDuckGoSearchResult[] = [];
  const seenUrls = new Set<string>();

  const pushUnique = (item: DuckDuckGoSearchResult) => {
    if (results.length >= cap) return;
    if (!item.snippet.trim() || !item.title.trim()) return;
    const key = item.url || item.title.toLowerCase();
    if (seenUrls.has(key)) return;
    seenUrls.add(key);
    results.push(item);
  };

  const heading = typeof json.Heading === 'string' ? json.Heading.trim() : '';
  const abstractText = typeof json.AbstractText === 'string' ? json.AbstractText.trim() : '';
  const abstractUrl = typeof json.AbstractURL === 'string' ? json.AbstractURL.trim() : '';
  const answer = typeof json.Answer === 'string' ? json.Answer.trim() : '';
  const definition = typeof json.Definition === 'string' ? json.Definition.trim() : '';
  const definitionUrl = typeof json.DefinitionURL === 'string' ? json.DefinitionURL.trim() : '';

  if (abstractText) {
    pushUnique({
      title: heading || 'DuckDuckGo Instant Summary',
      url: abstractUrl || 'https://duckduckgo.com/',
      snippet: abstractText.slice(0, 600),
      source: 'duckduckgo_instant',
    });
  }

  if (answer) {
    pushUnique({
      title: heading ? `${heading} — Direct Answer` : 'DuckDuckGo Answer',
      url: abstractUrl || 'https://duckduckgo.com/',
      snippet: decodeHtmlEntities(answer).slice(0, 500),
      source: 'duckduckgo_instant',
    });
  }

  if (definition) {
    pushUnique({
      title: heading ? `${heading} — Definition` : 'DuckDuckGo Definition',
      url: definitionUrl || abstractUrl || 'https://duckduckgo.com/',
      snippet: decodeHtmlEntities(definition).slice(0, 500),
      source: 'duckduckgo_instant',
    });
  }

  if (Array.isArray(json.Results)) {
    for (const rawItem of json.Results) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const text = typeof item.Text === 'string' ? decodeHtmlEntities(item.Text) : '';
      const url = typeof item.FirstURL === 'string' ? item.FirstURL.trim() : '';
      if (text && url) {
        pushUnique({
          title: text.split(' - ')[0]?.slice(0, 100) || heading || 'DuckDuckGo Result',
          url,
          snippet: text.slice(0, 420),
          source: 'duckduckgo_instant',
        });
      }
    }
  }

  const flattenTopics = (topics: unknown[]) => {
    for (const entry of topics) {
      if (results.length >= cap) break;
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      if (Array.isArray(obj.Topics)) {
        flattenTopics(obj.Topics);
        continue;
      }
      const text = typeof obj.Text === 'string' ? decodeHtmlEntities(obj.Text) : '';
      const firstUrl = typeof obj.FirstURL === 'string' ? obj.FirstURL.trim() : '';
      if (text) {
        const dashSplit = text.split(' - ');
        const title =
          dashSplit[0] && dashSplit[0].length <= 90
            ? dashSplit[0]
            : heading || text.slice(0, 80);
        pushUnique({
          title,
          url: firstUrl || abstractUrl || 'https://duckduckgo.com/',
          snippet: text.slice(0, 400),
          source: 'duckduckgo_instant',
        });
      }
    }
  };

  if (Array.isArray(json.RelatedTopics)) {
    flattenTopics(json.RelatedTopics);
  }

  return results;
}

export function simplifySearchTopicQuery(query: string): string {
  const cleanedTokens = query
    .replace(/[?!.,;:()[\]{}]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && !QUERY_NOISE_WORDS.has(tok.toLowerCase()));
  const simplified = cleanedTokens.join(' ').trim();
  return simplified.length >= 3 ? simplified : query.trim();
}

export function shouldTriggerAutoWebSearch(params: {
  prompt: string;
  verifiedSourcesCount: number;
  explicitUseWebSearch?: boolean;
  configEnabled?: boolean;
}): boolean {
  if (params.configEnabled === false) return false;
  if (params.explicitUseWebSearch === false) return false;
  const trimmed = params.prompt.trim();
  if (trimmed.length < 4) return false;
  if (TRIVIAL_CHAT_GREETINGS.has(trimmed.toLowerCase())) return false;
  if (params.explicitUseWebSearch === true) return true;
  // Auto-ground with DuckDuckGo when no verified chapter records matched or when query asks a specific study question
  if (params.verifiedSourcesCount === 0) return true;
  const lower = trimmed.toLowerCase();
  return /\b(latest|current|recent|who|when|where|discover|invent|example|application|formula|law|difference|compare|why|how)\b/i.test(
    lower
  );
}

export function formatDuckDuckGoGroundingBlock(
  query: string,
  results: DuckDuckGoSearchResult[]
): string {
  if (results.length === 0) return '';
  const lines = results.slice(0, 6).map((item, idx) => {
    const title = item.title.replace(/\s+/g, ' ').slice(0, 120);
    const snippet = item.snippet.replace(/\s+/g, ' ').slice(0, 360);
    return `[Web ${idx + 1}] ${title}\nURL: ${item.url}\nSnippet: ${snippet}`;
  });
  return `Live DuckDuckGo Web Search Context (Query: "${query}"):\n${lines.join('\n\n')}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const handle = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(handle);
  }
}

export async function searchDuckDuckGo(params: {
  query: string;
  maxResults?: number;
  fetchImpl?: typeof fetch;
}): Promise<DuckDuckGoSearchResponse> {
  const startedAt = Date.now();
  const cleanQuery = params.query.trim().slice(0, 260);
  const maxResults = Math.max(1, Math.min(10, params.maxResults ?? 6));
  const fetchImpl = params.fetchImpl ?? fetch;

  if (!cleanQuery) {
    return {
      ok: false,
      query: '',
      effectiveQuery: '',
      results: [],
      sourceEngine: 'none',
      latencyMs: 0,
      message: 'Search query cannot be empty.',
    };
  }

  // 1. Primary attempt: DuckDuckGo HTML web search endpoint
  try {
    const htmlRes = await fetchWithTimeout(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`,
      {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-IN,en;q=0.9',
        },
      },
      fetchImpl
    );

    if (htmlRes.status === 200) {
      const htmlText = await htmlRes.text();
      const parsedHtml = parseDuckDuckGoHtmlResults(htmlText, maxResults);
      if (parsedHtml.length > 0) {
        const latencyMs = Date.now() - startedAt;
        return {
          ok: true,
          query: cleanQuery,
          effectiveQuery: cleanQuery,
          results: parsedHtml,
          sourceEngine: 'duckduckgo-html',
          latencyMs,
          message: `Found ${parsedHtml.length} live DuckDuckGo web result(s) in ${latencyMs} ms.`,
        };
      }
    }
  } catch {
    // Fall through gracefully to Instant Answer JSON API
  }

  // 2. Fallback: DuckDuckGo Instant Answer JSON API (exact query, then simplified core topic)
  const candidateQueries = [cleanQuery];
  const simplified = simplifySearchTopicQuery(cleanQuery);
  if (simplified && simplified.toLowerCase() !== cleanQuery.toLowerCase()) {
    candidateQueries.push(simplified);
  }

  for (const candidate of candidateQueries) {
    try {
      const apiRes = await fetchWithTimeout(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(candidate)}&format=json&no_html=1&skip_disambig=1`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
          },
        },
        fetchImpl
      );
      if (apiRes.ok) {
        const json = (await apiRes.json()) as Record<string, unknown>;
        const parsedApi = parseDuckDuckGoInstantJson(json, maxResults);
        if (parsedApi.length > 0) {
          const latencyMs = Date.now() - startedAt;
          return {
            ok: true,
            query: cleanQuery,
            effectiveQuery: candidate,
            results: parsedApi,
            sourceEngine: 'duckduckgo-instant-api',
            latencyMs,
            message: `Retrieved ${parsedApi.length} DuckDuckGo Instant Answer result(s) in ${latencyMs} ms.`,
          };
        }
      }
    } catch {
      // Continue trying next candidate / fallback
    }
  }

  // 3. Final open encyclopedic search fallback when DuckDuckGo HTML is bot-challenged & topic is compound
  try {
    const wikiQuery = simplified || cleanQuery;
    const wikiRes = await fetchWithTimeout(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        wikiQuery
      )}&utf8=&format=json&srlimit=${maxResults}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'VidyaSetuEduPlatform/1.0',
        },
      },
      fetchImpl
    );
    if (wikiRes.ok) {
      const wikiJson = (await wikiRes.json()) as {
        query?: { search?: Array<{ title?: string; snippet?: string }> };
      };
      const items = wikiJson.query?.search ?? [];
      const mapped: DuckDuckGoSearchResult[] = [];
      for (const entry of items) {
        const title = (entry.title ?? '').trim();
        const snippet = decodeHtmlEntities(entry.snippet ?? '');
        if (!title || !snippet) continue;
        mapped.push({
          title,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
          snippet,
          source: 'wikipedia_fallback',
        });
      }

      if (mapped.length > 0) {
        const latencyMs = Date.now() - startedAt;
        return {
          ok: true,
          query: cleanQuery,
          effectiveQuery: wikiQuery,
          results: mapped,
          sourceEngine: 'wikipedia-fallback',
          latencyMs,
          message: `Retrieved ${mapped.length} open-knowledge reference result(s) for "${wikiQuery}" in ${latencyMs} ms.`,
        };
      }
    }
  } catch {
    // Return structured empty response below
  }

  const latencyMs = Date.now() - startedAt;
  return {
    ok: false,
    query: cleanQuery,
    effectiveQuery: simplified || cleanQuery,
    results: [],
    sourceEngine: 'none',
    latencyMs,
    message: 'No live web search results could be retrieved right now.',
  };
}

export function getDuckDuckGoStatus(webSearchEnabled = true): DuckDuckGoStatus {
  return {
    configured: true,
    enabled: Boolean(webSearchEnabled),
    engine: 'duckduckgo-web',
    requiresApiKey: false,
  };
}

export async function testDuckDuckGoConnection(
  fetchImpl: typeof fetch = fetch
): Promise<DuckDuckGoConnectionTestResult> {
  const probe = await searchDuckDuckGo({
    query: "Ohm's law",
    maxResults: 3,
    fetchImpl,
  });

  if (probe.ok && probe.results.length > 0) {
    return {
      ok: true,
      latencyMs: probe.latencyMs,
      resultCount: probe.results.length,
      sampleTitle: probe.results[0].title,
      sourceEngine: probe.sourceEngine,
      message: `DuckDuckGo search connected (${probe.sourceEngine} · ${probe.results.length} result(s) in ${probe.latencyMs} ms · sample: "${probe.results[0].title}").`,
    };
  }

  return {
    ok: false,
    latencyMs: probe.latencyMs,
    resultCount: 0,
    sourceEngine: probe.sourceEngine,
    message:
      'Unable to reach DuckDuckGo search endpoints from this server network right now.',
  };
}
