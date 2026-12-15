/**
 * Google Workspace OAuth Client Configuration (provisioned via AI Studio set_up_oauth)
 * Kept alongside the primary Firestore/Firebase Auth project so existing Firestore rules,
 * curriculum records, and student/admin accounts remain 100% intact.
 */

export const WORKSPACE_OAUTH_CONFIG = {
  projectId: 'gen-lang-client-0758294167',
  appId: '1:387912265160:web:0429629bf9c8d7e33164fd',
  apiKey: 'AIzaSyAJgWgOYWUvbe6yvcWG8dg009HhWdRKeX8',
  authDomain: 'gen-lang-client-0758294167.firebaseapp.com',
  storageBucket: 'gen-lang-client-0758294167.firebasestorage.app',
  messagingSenderId: '387912265160',
  oAuthClientId: '387912265160-1ndfvj0nn1v3mma3uam5ce4j3kvd7rmb.apps.googleusercontent.com',
} as const;

export const CONFIGURED_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/classroom.courses',
  'https://www.googleapis.com/auth/classroom.courseworkmaterials',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/chat.spaces.readonly',
  'https://www.googleapis.com/auth/chat.messages.create',
] as const;
