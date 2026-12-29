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

describe('Multi-board non-brand SEO landing pages', () => {
  it('defines unique clean lowercase slugs with keyword-first titles, 5 FAQs, and valid descriptions', () => {
    const seen = new Set<string>();
    for (const page of SEO_LANDING_PAGES) {
      assert.ok(page.path.startsWith('/'), `${page.path} must start with /`);
      assert.equal(page.path, page.path.toLowerCase(), `${page.path} must be lowercase`);
      assert.ok(!seen.has(page.path), `Duplicate path ${page.path}`);
      seen.add(page.path);

      const brandIdx = page.title.indexOf('VidyaSetu');
      assert.ok(brandIdx > 15, `${page.path} title must lead with non-brand keyword before VidyaSetu`);
      assert.ok(page.title.length <= 68, `${page.path} title too long (${page.title.length})`);
      assert.ok(
        page.description.length >= 115 && page.description.length <= 165,
        `${page.path} description length ${page.description.length}`
      );
      assert.ok(page.h1.length >= 20, `${page.path} h1 too short`);
      assert.equal(page.faqs.length, 5, `${page.path} should include 5 FAQs`);
      assert.ok(page.examPatternOverview && page.examPatternOverview.length > 40);
      assert.ok(page.preparationTips && page.preparationTips.length === 4);

      for (const rel of page.relatedPaths) {
        assert.ok(findSeoLandingPageByPath(rel), `Missing related path ${rel} referenced by ${page.path}`);
      }
    }
    assert.ok(SEO_LANDING_PAGES.length >= 20);
  });

  it('includes explicit nested routes and resolves dynamic board/subject/year slugs', () => {
    const hindi2026 = findSeoLandingPageByPath('/pyq/up-board-class-12-hindi-2026');
    assert.ok(hindi2026);
    assert.match(hindi2026.h1, /UP Board Class 12 Hindi Previous Year Question Paper 2026 PDF/i);

    const sci2026 = findSeoLandingPageByPath('/pyq/up-board-class-10-science-2026');
    assert.ok(sci2026);
    assert.equal(sci2026.classLevel, 10);

    const model2026 = findSeoLandingPageByPath('/model-paper/up-board-2026');
    assert.ok(model2026);
    assert.equal(model2026.category, 'Model Paper');

    const dynamicCbse = findSeoLandingPageByPath('/pyq/cbse-class-12-chemistry-2025');
    assert.ok(dynamicCbse);
    assert.equal(dynamicCbse.boardName, 'CBSE');
    assert.equal(dynamicCbse.classLevel, 12);
    assert.equal(dynamicCbse.subject, 'Chemistry');
    assert.equal(dynamicCbse.year, 2025);
    assert.equal(dynamicCbse.faqs.length, 5);
  });

  it('injects unique title, canonical, FAQPage + Article JSON-LD, and crawlable noscript HTML into index.html', () => {
    const baseHtml = fs.readFileSync('index.html', 'utf-8');
    const injected = injectSeoIntoHtml(baseHtml, '/pyq/up-board-class-12-hindi-2026');

    assert.match(injected, /<title>UP Board Class 12 Hindi PYQ 2026 Question Paper PDF \| VidyaSetu<\/title>/);
    assert.ok(injected.includes(`<link rel="canonical" href="${SITE_ORIGIN}/pyq/up-board-class-12-hindi-2026" />`));
    assert.ok(injected.includes('"@type":"FAQPage"'));
    assert.ok(injected.includes('"@type":"Article"'));
    assert.ok(injected.includes('"@type":"EducationalOccupationalCredential"'));
    assert.ok(injected.includes('<h1>UP Board Class 12 Hindi Previous Year Question Paper 2026 PDF Download</h1>'));

    const aboutInjected = injectSeoIntoHtml(baseHtml, '/about');
    assert.ok(aboutInjected.includes(`<link rel="canonical" href="${SITE_ORIGIN}/about" />`));
    assert.ok(aboutInjected.includes('"@type":"AboutPage"'));
  });

  it('builds valid CollectionPage + Article + EducationalOccupationalCredential + BreadcrumbList + FAQPage JSON-LD graph', () => {
    const page = findSeoLandingPageByPath('/model-paper/up-board-2026')!;
    const ld = buildLandingPageJsonLd(page) as { '@graph': Array<{ '@type': string }> };
    const types = ld['@graph'].map((node) => node['@type']);
    assert.ok(types.includes('CollectionPage'));
    assert.ok(types.includes('Article'));
    assert.ok(types.includes('BreadcrumbList'));
    assert.ok(types.includes('FAQPage'));
  });

  it('includes /pyq/school/upmsp master archive page and injects #root fallback HTML for hubs and landing pages', () => {
    const upmspHub = findSeoLandingPageByPath('/pyq/school/upmsp');
    assert.ok(upmspHub, '/pyq/school/upmsp should be registered');
    assert.match(upmspHub.title, /UPMSP/i);
    assert.equal(upmspHub.faqs.length, 5);

    const baseHtml = fs.readFileSync('index.html', 'utf-8');
    const upmspHtml = injectSeoIntoHtml(baseHtml, '/pyq/school/upmsp');
    assert.ok(upmspHtml.includes(`<link rel="canonical" href="${SITE_ORIGIN}/pyq/school/upmsp" />`));
    assert.ok(upmspHtml.includes('<div id="root"><main'));
    assert.ok(upmspHtml.includes('UPMSP UP Board Previous Year Question Papers (PYQ) Class 10 &amp; 12 PDF'));

    const pyqHubHtml = injectSeoIntoHtml(baseHtml, '/pyq');
    assert.ok(pyqHubHtml.includes(`<link rel="canonical" href="${SITE_ORIGIN}/pyq" />`));
    assert.ok(pyqHubHtml.includes('"@type":"CollectionPage"'));
    assert.ok(pyqHubHtml.includes('"@type":"BreadcrumbList"'));
    assert.ok(pyqHubHtml.includes('<div id="root"><main'));
    assert.ok(pyqHubHtml.includes('<meta name="robots" content="index, follow" />'));

    const class10Html = injectSeoIntoHtml(baseHtml, '/up-board/class-10');
    assert.ok(class10Html.includes(`<link rel="canonical" href="${SITE_ORIGIN}/up-board/class-10" />`));
    assert.ok(class10Html.includes('UP Board Class 10 (High School) PYQ, Model Papers &amp; Notes PDF'));
  });

  it('keeps static sitemap.xml and robots.txt aligned with noindex rules', () => {
    const sitemap = fs.readFileSync('public/sitemap.xml', 'utf-8');
    const robots = fs.readFileSync('public/robots.txt', 'utf-8');

    assert.ok(sitemap.includes(`${SITE_ORIGIN}/pyq/school/upmsp`));
    assert.ok(!sitemap.includes(`${SITE_ORIGIN}/audio`), 'noindex /audio must not appear in sitemap.xml');
    assert.ok(!robots.includes('Allow: /audio'), 'noindex /audio should not be listed under Allow in robots.txt');
  });
});
