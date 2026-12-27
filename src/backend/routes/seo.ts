/**
 * SEO Sitemap & Robots Routes for Google Search Ranking
 * Generates dynamic sitemap.xml and robots.txt optimized for board exam PYQs and notes.
 */

import { Router, type Request, type Response } from 'express';

export const seoRouter = Router();

seoRouter.get('/sitemap.xml', (_req: Request, res: Response) => {
  const domain = 'https://study-app-ten-alpha.vercel.app';
  const now = new Date().toISOString().slice(0, 10);

  const urls = [
    { loc: `${domain}/`, priority: '1.0', changefreq: 'daily' },
    { loc: `${domain}/normal`, priority: '0.9', changefreq: 'daily' },
    { loc: `${domain}/audio`, priority: '0.8', changefreq: 'weekly' },
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${now}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(xml);
});

seoRouter.get('/robots.txt', (_req: Request, res: Response) => {
  const domain = 'https://study-app-ten-alpha.vercel.app';
  const txt = `User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/admin
Disallow: /api/student

Sitemap: ${domain}/sitemap.xml
`;

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(txt);
});
