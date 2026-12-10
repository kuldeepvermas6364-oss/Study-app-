/**
 * Vercel Serverless API Entry Point
 * Reuses the exact same Express app architecture as server.ts.
 */

import { createApiApp } from '../src/backend/app.ts';

const app = createApiApp();

export default app;
