/**
 * Safe JSON Response Parsing Helpers
 * Prevents opaque "Unexpected token '<', \"<!doctype \"... is not valid JSON" crashes
 * when an endpoint returns HTML (e.g., SPA fallback or proxy error page) instead of JSON.
 */

export function looksLikeHtmlDocument(rawText: string, contentType = ''): boolean {
  const ct = contentType.trim().toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return true;
  }
  const trimmed = rawText.trimStart().slice(0, 64).toLowerCase();
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body') ||
    trimmed.startsWith('<?xml')
  );
}

export interface SafeJsonParseResult<T = Record<string, unknown>> {
  ok: boolean;
  isHtml: boolean;
  data: T | null;
  errorMessage?: string;
}

export function safeParseJsonText<T = Record<string, unknown>>(
  rawText: string,
  contentType = '',
  contextLabel = 'API request'
): SafeJsonParseResult<T> {
  if (looksLikeHtmlDocument(rawText, contentType)) {
    return {
      ok: false,
      isHtml: true,
      data: null,
      errorMessage: `${contextLabel} received an HTML page instead of JSON. Check that the backend /api server route is active and reachable.`,
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: true,
      isHtml: false,
      data: {} as T,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: true,
      isHtml: false,
      data: parsed,
    };
  } catch {
    return {
      ok: false,
      isHtml: false,
      data: null,
      errorMessage: `${contextLabel} returned an invalid non-JSON response.`,
    };
  }
}

export async function readSafeJsonResponse<T = Record<string, unknown>>(
  res: Response,
  contextLabel = 'API request'
): Promise<SafeJsonParseResult<T>> {
  const contentType = res.headers.get('content-type') ?? '';
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      isHtml: false,
      data: null,
      errorMessage: `${contextLabel} failed while reading server response.`,
    };
  }
  return safeParseJsonText<T>(rawText, contentType, contextLabel);
}

export function extractErrorMessageFromBody(
  data: unknown,
  fallbackMessage: string
): string {
  if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    if (typeof rec.error === 'string' && rec.error.trim()) {
      return rec.error.trim();
    }
    if (
      rec.error &&
      typeof rec.error === 'object' &&
      typeof (rec.error as Record<string, unknown>).message === 'string'
    ) {
      return String((rec.error as Record<string, unknown>).message).trim();
    }
    if (typeof rec.message === 'string' && rec.message.trim()) {
      return rec.message.trim();
    }
  }
  return fallbackMessage;
}
