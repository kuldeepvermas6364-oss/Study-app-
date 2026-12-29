/**
 * Post-build Static SEO Prerender Script for Vercel CDN
 *
 * Generates real static HTML files at `dist/<route>/index.html` for every
 * indexable SEO landing page, hub route, board archive route, core /notes/* page,
 * and trust page so Vercel CDN serves unique <title>, <meta>, canonical URL,
 * JSON-LD structured data, and crawlable semantic <h1> HTML BEFORE the SPA catch-all rewrite.
 *
 * Also writes a synchronized `dist/sitemap.xml` excluding noindex routes like /audio.
 */

import fs from 'node:fs';
import path from 'node:path';
import { SITE_ORIGIN } from '../src/shared/domain/seo.ts';
import { injectSeoIntoHtml, SEO_LANDING_PAGES } from '../src/shared/domain/seoLandingPages.ts';

const DIST_DIR = path.resolve(process.cwd(), 'dist');
const BASE_HTML_PATH = path.join(DIST_DIR, 'index.html');

interface SitemapEntry {
  route: string;
  priority: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
}

const HUB_ENTRIES: SitemapEntry[] = [
  { route: '/', priority: '1.0', changefreq: 'daily' },
  { route: '/normal', priority: '0.9', changefreq: 'daily' },
  { route: '/explore', priority: '0.9', changefreq: 'daily' },
  { route: '/pyq', priority: '0.95', changefreq: 'daily' },
  { route: '/study', priority: '0.9', changefreq: 'daily' },
  { route: '/search', priority: '0.95', changefreq: 'daily' },
  { route: '/up-board/class-10', priority: '0.9', changefreq: 'daily' },
  { route: '/up-board/class-12', priority: '0.9', changefreq: 'daily' },
  { route: '/up-board/class-12/science', priority: '0.85', changefreq: 'weekly' },
  { route: '/up-board/class-12/commerce', priority: '0.8', changefreq: 'weekly' },
  { route: '/up-board/class-12/arts', priority: '0.8', changefreq: 'weekly' },
];

const NOTES_ENTRIES: SitemapEntry[] = [
  { route: '/notes/up-board-class-12-physics', priority: '0.85', changefreq: 'weekly' },
  { route: '/notes/up-board-class-10-science', priority: '0.85', changefreq: 'weekly' },
  { route: '/notes/up-board-class-12-hindi', priority: '0.85', changefreq: 'weekly' },
  { route: '/notes/cbse-class-12-physics', priority: '0.8', changefreq: 'weekly' },
  { route: '/notes/cbse-class-10-science', priority: '0.8', changefreq: 'weekly' },
];

const TRUST_ENTRIES: SitemapEntry[] = [
  { route: '/about', priority: '0.6', changefreq: 'monthly' },
  { route: '/contact', priority: '0.6', changefreq: 'monthly' },
  { route: '/privacy-policy', priority: '0.5', changefreq: 'monthly' },
  { route: '/disclaimer', priority: '0.5', changefreq: 'monthly' },
];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSitemapEntries(): SitemapEntry[] {
  const seen = new Set<string>();
  const all: SitemapEntry[] = [];

  const landingEntries: SitemapEntry[] = SEO_LANDING_PAGES.map((page) => ({
    route: page.path,
    priority: page.priority,
    changefreq: page.changefreq,
  }));

  for (const entry of [...HUB_ENTRIES, ...landingEntries, ...NOTES_ENTRIES, ...TRUST_ENTRIES]) {
    if (seen.has(entry.route)) continue;
    seen.add(entry.route);
    all.push(entry);
  }

  return all;
}

function main(): void {
  if (!fs.existsSync(BASE_HTML_PATH)) {
    throw new Error(`Cannot prerender SEO routes: ${BASE_HTML_PATH} not found. Run vite build first.`);
  }

  const baseHtml = fs.readFileSync(BASE_HTML_PATH, 'utf-8');
  const entries = buildSitemapEntries();
  let writtenCount = 0;

  for (const entry of entries) {
    if (entry.route === '/') continue;

    const cleanRelative = entry.route.replace(/^\/+/, '').replace(/\/+$/, '');
    if (!cleanRelative || cleanRelative.includes('..')) continue;

    const renderedHtml = injectSeoIntoHtml(baseHtml, entry.route);
    const outDir = path.join(DIST_DIR, cleanRelative);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'index.html'), renderedHtml, 'utf-8');
    writtenCount += 1;
  }

  const today = new Date().toISOString().slice(0, 10);
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries
  .map(
    (entry) => `  <url>
    <loc>${escapeXml(`${SITE_ORIGIN}${entry.route}`)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>
`;

  fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf-8');
  console.log(`[prerender-seo] Generated ${writtenCount} static route HTML files and dist/sitemap.xml (${entries.length} URLs).`);
}

main();
