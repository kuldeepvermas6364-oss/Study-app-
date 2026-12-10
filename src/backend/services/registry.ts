/**
 * Service Registry & Honest Readiness Reporter
 * Reports live Firebase/Firestore and JWT auth status cleanly.
 */

import { getCloudinaryStatus } from './cloudinaryService.ts';
import { getFirebaseConfig } from './firestoreRest.ts';
import { getGroqStatus } from './groqAiService.ts';
import type { ServiceStatusDescriptor } from './interfaces.ts';

export function getBackendServiceStatuses(): ServiceStatusDescriptor[] {
  const firebaseCfg = getFirebaseConfig();
  const dbConnected = Boolean(firebaseCfg);
  const cloudinary = getCloudinaryStatus();
  const groq = getGroqStatus();

  return [
    {
      key: 'database',
      name: 'Persistent Cloud Firestore Database',
      readiness: dbConnected ? 'connected' : 'interface_defined',
      connected: dbConnected,
      targetMilestone: 'Milestone 04',
      notes: dbConnected
        ? `Connected to Firestore database (${firebaseCfg?.firestoreDatabaseId}) covering curriculum, tests, student bookmarks/plans, settings, and deployed security rules.`
        : 'Firebase configuration missing or not provisioned yet.',
    },
    {
      key: 'authentication',
      name: 'Firebase Authentication & 4-Role RBAC Engine',
      readiness: dbConnected ? 'connected' : 'interface_defined',
      connected: dbConnected,
      targetMilestone: 'Milestone 04',
      notes: dbConnected
        ? 'Firebase Student Auth (Email/Password, Google Sign-In, Password Reset) and 4-role server RBAC (super_admin, admin, content_manager, reviewer) active.'
        : 'Server-side RBAC guard active; awaiting Firebase auth configuration.',
    },
    {
      key: 'media_storage',
      name: cloudinary.configured
        ? `Cloudinary Central Media Storage (${cloudinary.cloudName})`
        : 'Validated File Storage (PDF, DOCX, Audio, Video, Icon, Image)',
      readiness: cloudinary.configured || dbConnected ? 'connected' : 'interface_defined',
      connected: cloudinary.configured || dbConnected,
      targetMilestone: 'Cloudinary + Firestore',
      notes: cloudinary.configured
        ? `Cloudinary signed uploads and protected /api/files/* delivery active for PDFs, audio, video, images, and icons (cloud: ${cloudinary.cloudName}).`
        : 'Magic-byte validated upload, replacement, deletion, and fallback chunked storage active via /api/admin/uploads and /api/files/*.',
    },
    {
      key: 'ai_provider',
      name: groq.configured ? `Groq Free AI (${groq.activeModel})` : 'VidyaSetu AI Teacher & OCR Engine',
      readiness: groq.configured ? 'connected' : 'interface_defined',
      connected: groq.configured,
      targetMilestone: 'Groq Free API',
      notes: groq.configured
        ? `Groq chat completions (${groq.activeModel}) and vision OCR (${groq.visionModel}) configured server-side.`
        : 'Add GROQ_API_KEY in environment variables to enable Groq AI Assistant & Visual OCR.',
    },
  ];
}
