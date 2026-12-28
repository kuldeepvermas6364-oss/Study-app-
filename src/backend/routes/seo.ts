/**
 * SEO Sitemap & Robots Routes for Google Search Indexing
 * Exposes public study, PYQ, model paper, and trust pages while blocking /admin-portal and /api/*.
 */

import { Router, type Request, type Response } from 'express';
import { SITE_ORIGIN } from '../../shared/domain/seo.ts';
import { SEO_LANDING_PAGES } from '../../shared/domain/seoLandingPages.ts';
import { getContentSeoMetaMapAsync } from '../services/seoRegistryStore.ts';

export const seoRouter = Router();

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

seoRouter.get('/sitemap.xml', async (_req: Request, res: Response) => {
  const now = new Date().toISOString().slice(0, 10);

  const staticUrls: Array<{ loc: string; priority: string; changefreq: string }> = [
    { loc: `${SITE_ORIGIN}/`, priority: '1.0', changefreq: 'daily' },
    { loc: `${SITE_ORIGIN}/normal`, priority: '0.9', changefreq: 'daily' },
    { loc: `${SITE_ORIGIN}/audio`, priority: '0.9', changefreq: 'daily' },
    { loc: `${SITE_ORIGIN}/explore`, priority: '0.9', changefreq: 'daily' },
    { loc: `${SITE_ORIGIN}/pyq`, priority: '0.95', changefreq: 'daily' },
    { loc: `${SITE_ORIGIN}/study`, priority: '0.9', changefreq: 'daily' },
    { loc: `${SITE_ORIGIN}/search`, priority: '0.95', changefreq: 'daily' },
    { loc: `${SITE_ORIGIN}/up-board/class-10`, priority: '0.9', changefreq: 'daily' },
    { loc: `${SITE_ORIGIN}/up-board/class-12`, priority: '0.9', changefreq: 'daily' },
    { loc: `${SITE_ORIGIN}/up-board/class-12/science`, priority: '0.85', changefreq: 'weekly' },
    { loc: `${SITE_ORIGIN}/up-board/class-12/commerce`, priority: '0.8', changefreq: 'weekly' },
    { loc: `${SITE_ORIGIN}/up-board/class-12/arts`, priority: '0.8', changefreq: 'weekly' },
    ...SEO_LANDING_PAGES.map((page) => ({
      loc: `${SITE_ORIGIN}${page.path}`,
      priority: page.priority,
      changefreq: page.changefreq,
    })),
    { loc: `${SITE_ORIGIN}/notes/up-board-class-12-physics`, priority: '0.85', changefreq: 'weekly' },
    { loc: `${SITE_ORIGIN}/notes/up-board-class-10-science`, priority: '0.85', changefreq: 'weekly' },
    { loc: `${SITE_ORIGIN}/notes/up-board-class-12-hindi`, priority: '0.85', changefreq: 'weekly' },
    { loc: `${SITE_ORIGIN}/notes/cbse-class-12-physics`, priority: '0.8', changefreq: 'weekly' },
    { loc: `${SITE_ORIGIN}/notes/cbse-class-10-science`, priority: '0.8', changefreq: 'weekly' },
    { loc: `${SITE_ORIGIN}/about`, priority: '0.6', changefreq: 'monthly' },
    { loc: `${SITE_ORIGIN}/contact`, priority: '0.6', changefreq: 'monthly' },
    { loc: `${SITE_ORIGIN}/privacy-policy`, priority: '0.5', changefreq: 'monthly' },
    { loc: `${SITE_ORIGIN}/disclaimer`, priority: '0.5', changefreq: 'monthly' },
  ];

  const seenLocs = new Set(staticUrls.map((u) => u.loc));
  const dynamicUrls: Array<{ loc: string; priority: string; changefreq: string; lastmod?: string }> = [];

  try {
    const metaMap = await getContentSeoMetaMapAsync();
    for (const record of Object.values(metaMap)) {
      if (record.isPublic === false || !record.slug) continue;
      const cleanSlug = record.slug.startsWith('/') ? record.slug : `/${record.slug}`;
      const loc = `${SITE_ORIGIN}${cleanSlug}`;
      if (seenLocs.has(loc)) continue;
      seenLocs.add(loc);
      dynamicUrls.push({
        loc,
        priority: '0.75',
        changefreq: 'weekly',
        lastmod: record.updatedAt ? record.updatedAt.slice(0, 10) : now,
      });
    }
  } catch {
    // Graceful fallback: always serve core public routes even if Firestore is unavailable.
  }

  const allUrls = [...staticUrls, ...dynamicUrls.slice(0, 500)];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${allUrls
  .map(
    (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${'lastmod' in u && u.lastmod ? u.lastmod : now}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(xml);
});

seoRouter.get('/robots.txt', (_req: Request, res: Response) => {
  const txt = `User-agent: *
Allow: /
Allow: /normal
Allow: /audio
Allow: /explore
Allow: /pyq
Allow: /pyq/
Allow: /study
Allow: /model-paper/
Allow: /notes/
Allow: /search
Allow: /up-board/
Allow: /about
Allow: /contact
Allow: /privacy-policy
Allow: /disclaimer
Disallow: /admin-portal
Disallow: /admin
Disallow: /admin-login
Disallow: /api/

Sitemap: ${SITE_ORIGIN}/sitemap.xml
`;

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(txt);
});
