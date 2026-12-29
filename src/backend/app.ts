/**
 * Express Backend Application Factory
 * Shared between local/Node server.ts and Vercel serverless api/index.ts.
 */

import express, { type NextFunction, type Request, type Response } from 'express';
import { createRateLimiter } from './middleware/rateLimit.ts';
import { adsRouter } from './routes/ads.ts';
import { adsterraRouter } from './routes/adsterra.ts';
import { adminRouter } from './routes/admin.ts';
import { adminAiManagerRouter } from './routes/adminAiManager.ts';
import { aiRouter } from './routes/ai.ts';
import { curriculumRouter } from './routes/curriculum.ts';
import { publicContactRouter } from './routes/contact.ts';
import { filesRouter } from './routes/files.ts';
import { healthRouter } from './routes/health.ts';
import { integrationsRouter } from './routes/integrations.ts';
import { notificationsRouter } from './routes/notifications.ts';
import { pyqRouter } from './routes/pyq.ts';
import { adminQuotaRouter, syncVersionsRouter } from './routes/quota.ts';
import { scannerRouter } from './routes/scanner.ts';
import { studentRouter } from './routes/student.ts';
import { adminVideosRouter, videosRouter } from './routes/videos.ts';
import { seoRouter } from './routes/seo.ts';
import { adminSeoRouter, seoApiRouter } from './routes/seoApi.ts';
import { bumpContentVersionAsync } from './services/contentVersionStore.ts';

export function createApiApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '24mb' }));
  app.use('/api', createRateLimiter({ keyPrefix: 'api', windowMs: 60_000, maxRequests: 120 }));
  app.use('/api/public/contact', createRateLimiter({ keyPrefix: 'contact', windowMs: 10 * 60_000, maxRequests: 5 }));
  app.use('/api/ai', createRateLimiter({ keyPrefix: 'ai', windowMs: 60_000, maxRequests: 30 }));
  app.use('/api/scanner', createRateLimiter({ keyPrefix: 'scanner', windowMs: 60_000, maxRequests: 15 }));

  // Security headers for API responses
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Automatically invalidate affected cached study data & bump version on successful Admin writes
  app.use('/api/admin', (req, res, next) => {
    const isMutation =
      req.method === 'POST' ||
      req.method === 'PUT' ||
      req.method === 'PATCH' ||
      req.method === 'DELETE';
    const isReadOnlyPost =
      req.path.startsWith('/quota/') ||
      req.path === '/seo/suggest-tags' ||
      req.path === '/ai-manager/tts' ||
      req.path === '/ai-manager/stt' ||
      req.path === '/adsterra/test' ||
      req.path === '/integrations/workspace/verify';
    if (isMutation && !isReadOnlyPost) {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
          const scopes = req.path.startsWith('/adsterra')
            ? (['adControls'] as const)
            : req.path.startsWith('/videos')
            ? (['media'] as const)
            : req.path.startsWith('/seo/')
            ? (['curriculum', 'pyq'] as const)
            : req.path.startsWith('/pyq') || req.path.startsWith('/question-papers') || req.path.startsWith('/repeated')
            ? (['pyq'] as const)
            : req.path.startsWith('/integrations') || req.path.startsWith('/ai-manager')
            ? ([] as const)
            : (['curriculum', 'pyq', 'media'] as const);
          if (scopes.length > 0) {
            void bumpContentVersionAsync({
              scopes: [...scopes],
              clearCaches: true,
              persistRemote: false,
            }).catch(() => undefined);
          }
        }
      });
    }
    next();
  });

  app.use('/', seoRouter);
  app.use('/api', healthRouter);
  app.use('/api/sync', syncVersionsRouter);
  app.use('/api/seo', seoApiRouter);
  app.use('/api/public', publicContactRouter);
  app.use('/api/ads', adsRouter);
  app.use('/api/curriculum', curriculumRouter);
  app.use('/api/pyq', pyqRouter);
  app.use('/api/files', filesRouter);
  app.use('/api/student', studentRouter);
  app.use('/api/videos', videosRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/scanner', scannerRouter);
  app.use('/api/admin/quota', adminQuotaRouter);
  app.use('/api/admin/seo', adminSeoRouter);
  app.use('/api/admin/videos', adminVideosRouter);
  app.use('/api/admin/integrations', integrationsRouter);
  app.use('/api/admin/adsterra', adsterraRouter);
  app.use('/api/admin/ai-manager', adminAiManagerRouter);
  app.use('/api/admin', adminRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : typeof (err as { statusCode?: number })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
    if (status >= 500) {
      console.error('[api-error]', err instanceof Error ? err.message : 'Unknown error');
    }
    const message =
      status === 413
        ? 'Upload payload exceeded single-request capacity. Use chunked or direct upload.'
        : status >= 500
        ? 'Internal server error. Please try again shortly.'
        : err instanceof Error && err.message
        ? err.message
        : 'Request could not be processed.';
    res.status(status).json({ error: message });
  });

  return app;
}

