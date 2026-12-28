/**
 * Primary Node.js Server Entry Point (Port 3000)
 * Mounts Express API routes and Vite middleware in development,
 * or serves built static assets in production.
 */

import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createApiApp } from './src/backend/app.ts';
import { startAiAdminSchedulerLoop } from './src/backend/services/aiAdminScheduler.ts';
import { startAdsterraAutoSyncScheduler } from './src/backend/services/adsterraService.ts';
import { getStaticPageSeoByPath } from './src/shared/domain/seo.ts';
import {
  findSeoLandingPageByPath,
  injectSeoIntoHtml,
} from './src/shared/domain/seoLandingPages.ts';

async function startServer() {
  const app = createApiApp();
  const port = Number(process.env.PORT || 3000);
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'vidyasetu-disable-hmr-ws',
          transform(code, id) {
            if (
              id.includes('vite/dist/client/client.mjs') &&
              code.includes('createWebSocketModuleRunnerTransport')
            ) {
              return {
                code: code
                  .replace(
                    'console.debug("[vite] connecting...");',
                    'console.debug("[vite] HMR disabled.");'
                  )
                  .replace(
                    /(?:let\s+)?wsTransport\s*=\s*createWebSocketModuleRunnerTransport\(\{[\s\S]*?\}\);/g,
                    (match) =>
                      match.startsWith('let ')
                        ? 'let wsTransport = { async connect() {}, async disconnect() {}, send() {} };'
                        : 'wsTransport = { async connect() {}, async disconnect() {}, send() {} };'
                  ),
                map: null,
              };
            }
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Inject unique non-brand SEO HTML metadata for landing & trust routes in dev too
    app.use(async (req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.includes('.')) {
        next();
        return;
      }
      const hasRouteSeo = Boolean(
        findSeoLandingPageByPath(req.path) || getStaticPageSeoByPath(req.path)
      );
      if (!hasRouteSeo) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawTemplate = fs.readFileSync(indexPath, 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawTemplate);
        const injected = injectSeoIntoHtml(transformed, req.path);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(injected);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (!fs.existsSync(indexFile)) {
        res.status(404).send('Build output not found. Run npm run build first.');
        return;
      }
      const hasRouteSeo = Boolean(
        findSeoLandingPageByPath(req.path) || getStaticPageSeoByPath(req.path)
      );
      if (hasRouteSeo) {
        const rawHtml = fs.readFileSync(indexFile, 'utf-8');
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .send(injectSeoIntoHtml(rawHtml, req.path));
        return;
      }
      res.sendFile(indexFile);
    });
  }

  app.listen(port, '0.0.0.0', () => {
    startAiAdminSchedulerLoop(30_000);
    startAdsterraAutoSyncScheduler(60_000);
    console.log(`VidyaSetu server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
