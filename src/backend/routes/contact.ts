/**
 * Public Contact & Support Inquiry Route
 * Allows students, parents, and educators to submit feedback or copyright/content requests.
 */

import { Router, type Request, type Response } from 'express';

export interface PublicContactSubmission {
  id: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  submittedAt: string;
}

const CONTACT_LOG_MAX = 200;
const recentContactSubmissions: PublicContactSubmission[] = [];

export const publicContactRouter = Router();

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

publicContactRouter.post('/contact', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const topic = typeof body.topic === 'string' ? body.topic.trim() : 'General Inquiry';
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (name.length < 2 || name.length > 100) {
    res.status(400).json({ ok: false, error: 'Please enter your name (2–100 characters).' });
    return;
  }
  if (!isValidEmail(email) || email.length > 160) {
    res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
    return;
  }
  if (message.length < 10 || message.length > 2000) {
    res.status(400).json({
      ok: false,
      error: 'Please enter a message between 10 and 2000 characters.',
    });
    return;
  }

  const entry: PublicContactSubmission = {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name,
    email,
    topic: topic.slice(0, 80) || 'General Inquiry',
    message,
    submittedAt: new Date().toISOString(),
  };

  recentContactSubmissions.unshift(entry);
  if (recentContactSubmissions.length > CONTACT_LOG_MAX) {
    recentContactSubmissions.length = CONTACT_LOG_MAX;
  }

  res.status(201).json({
    ok: true,
    referenceId: entry.id,
    submittedAt: entry.submittedAt,
    message: 'Thank you for contacting VidyaSetu. Your message has been received and logged for review.',
  });
});

export function getRecentPublicContactSubmissions(): PublicContactSubmission[] {
  return [...recentContactSubmissions];
}
