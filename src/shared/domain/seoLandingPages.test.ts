import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { SITE_ORIGIN } from './seo.ts';
import {
  buildLandingPageJsonLd,
  findSeoLandingPageByPath,
  injectSeoIntoHtml,
  SEO_LANDING_PAGES,
} from './seoLandingPages.ts';

describe('UP Board non-brand SEO landing pages', () => {
  it('defines unique clean lowercase slugs with keyword-first titles and valid descriptions', () => {
    const seen = new Set<string>();
    for (const page of SEO_LANDING_PAGES) {
      assert.ok(page.path.startsWith('/'), `${page.path} must start with /`);
      assert.equal(page.path, page.path.toLowerCase(), `${page.path} must be lowercase`);
      assert.ok(!seen.has(page.path), `Duplicate path ${page.path}`);
      seen.add(page.path);

      // Keyword must come BEFORE the brand name so Google ranks non-brand queries first
      const brandIdx = page.title.indexOf('VidyaSetu');
      assert.ok(brandIdx > 15, `${page.path} title must lead with non-brand keyword before VidyaSetu`);
      assert.ok(page.title.length <= 68, `${page.path} title too long (${page.title.length})`);
      assert.ok(
        page.description.length >= 115 && page.description.length <= 165,
        `${page.path} description length ${page.description.length}`
      );
      assert.ok(page.h1.length >= 20, `${page.path} h1 too short`);
      assert.ok(page.faqs.length >= 1, `${page.path} should include at least 1 FAQ`);

      for (const rel of page.relatedPaths) {
        assert.ok(findSeoLandingPageByPath(rel), `Missing related path ${rel} referenced by ${page.path}`);
      }
    }
    assert.ok(SEO_LANDING_PAGES.length >= 15);
  });

  it('includes the user requested PYQ 2025 UP Board Hindi Medium landing page', () => {
    const page = findSeoLandingPageByPath('/pyq-2025-up-board-hindi-medium');
    assert.ok(page);
    assert.match(page.title, /PYQ 2025/i);
    assert.match(page.title, /Hindi Medium/i);
    assert.equal(page.year, 2025);
  });

  it('injects unique title, canonical, FAQPage JSON-LD, and crawlable noscript HTML into index.html', () => {
    const baseHtml = fs.readFileSync('index.html', 'utf-8');
    const injected = injectSeoIntoHtml(baseHtml, '/pyq-2025-up-board-hindi-medium');

    assert.match(injected, /<title>UP Board PYQ 2025 Hindi Medium PDF Class 10 &amp; 12 \| VidyaSetu<\/title>/);
    assert.ok(injected.includes(`<link rel="canonical" href="${SITE_ORIGIN}/pyq-2025-up-board-hindi-medium" />`));
    assert.ok(injected.includes('"@type":"FAQPage"'));
    assert.ok(injected.includes('<h1>UP Board PYQ 2025 Hindi Medium'));
    assert.ok(injected.includes('href="/up-board-pyq-2026-hindi-medium"'));
  });

  it('builds valid CollectionPage + BreadcrumbList + FAQPage JSON-LD graph', () => {
    const page = findSeoLandingPageByPath('/up-board-model-paper-2026-pdf')!;
    const ld = buildLandingPageJsonLd(page) as { '@graph': Array<{ '@type': string }> };
    const types = ld['@graph'].map((node) => node['@type']);
    assert.ok(types.includes('CollectionPage'));
    assert.ok(types.includes('BreadcrumbList'));
    assert.ok(types.includes('FAQPage'));
  });
});
