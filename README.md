# VidyaSetu — Accessible Smart Education Platform

A production-ready, WCAG 2.2 AA accessible educational platform built strictly for **Class 10** and **Class 12** students, serving both sighted learners (**Normal Learning Mode**) and blind or visually impaired learners (**Audio Learning Mode**) on one shared Firebase backend, database schema, and student account system — alongside a separate role-based **Admin Panel** (`/admin`).

---

## Core Architecture

- **Two Unified Student Learning Modes**:
  1. **Normal Learning Mode** (`/normal`): Visual dashboard for Class 10 & 12 across dynamic Education Boards, Academic Streams (including Class 12 Science, Arts/Humanities, Commerce, Music, and custom streams), Subjects, Chapters, Topics, Study Notes & PDFs, 5-Year PYQs, Repeated Question Analysis, Practice Tests, Bookmarks, and Personal Study Plans.
  2. **Audio Learning Mode** (`/audio`): Screen-reader-friendly, voice-first experience with an ON/OFF Built-in Voice Navigation switch (compatible with Android TalkBack, VoiceOver, NVDA, and JAWS), distraction-free audio playback, audio lessons, and spoken practice quizzes.
- **Real Backend, Authentication & Storage (Firebase + Express)**:
  - **Firebase Authentication**: Student registration (Email/Password + Google Sign-In), login, password reset, email verification notice, and session persistence. **Public Admin signup is disabled.**
  - **Cloud Firestore + Security Rules** (`firestore.rules`): Server-verified REST API + rules enforcing strict `Class 10 / 12` academic structures, student-owned private records (`student_profiles`, `student_progress`, `bookmarks`, `study_plans`, `test_attempts`), and published-only student reads.
  - **File Storage & Magic-Byte Validation** (`storage.rules` + `/api/admin/uploads`): Safe upload, replacement, preview, and deletion for PDFs, DOCX (with plain-text extraction), Audio lessons, Images, and Subject Icons with chunked Firestore fallback when a GCS bucket is not provisioned.
  - **4-Role Admin RBAC**: `super_admin`, `admin`, `content_manager`, and `reviewer`, enforced in both Express middleware and Firestore security rules.
- **PWA & Future Android Code Reuse**:
  - Installable PWA (`vite-plugin-pwa`, manifest + service worker) and responsive mobile app-like Admin navigation.
  - Shared domain models, validation, RBAC, upload security, and test grading live in `src/shared/` for reuse across Web, Vercel serverless API (`api/index.ts`), and future Android clients.

---

## Folder Structure

```text
├── api/index.ts                 # Vercel serverless entry point wrapping Express app
├── server.ts                    # Local & Node.js server (Express + Vite on port 3000)
├── vercel.json                  # Vercel SPA + /api/* routing & security headers
├── firebase-applet-config.json  # Client Firebase project configuration (public keys only)
├── firebase-blueprint.json      # Firestore collection blueprint
├── firestore.rules              # Deployed Cloud Firestore RBAC & validation rules
├── storage.rules                # Firebase Storage security rules
├── src/
│   ├── shared/
│   │   ├── types/academic.ts    # Domain interfaces (Class 10 & 12, RBAC, Tests, Storage)
│   │   ├── database/schema.ts   # Complete database collection specification
│   │   └── domain/              # Pure logic & unit tests (RBAC, grading, uploads, voice)
│   ├── backend/
│   │   ├── app.ts               # Express app factory
│   │   ├── middleware/          # Auth token verification, RBAC guards, rate limiter
│   │   ├── routes/              # /health, /curriculum, /pyq, /student, /admin, /files
│   │   └── services/            # Firestore REST client & server storage integration
│   └── components/
│       ├── student/             # Student Auth, Bookmarks, Study Plans, Practice Tests, Notes
│       ├── admin/               # Admin CMS (19 modules: Curriculum, Content, Tests, Assets, RBAC)
│       └── views/               # LandingPage, NormalLearningDashboard, AudioLearningDashboard, AdminPanel
```

---

## Local Development Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Create `.env.local` from template**:
   ```bash
   cp .env.example .env.local
   ```
   Never prefix private secrets with `VITE_`.
3. **Firebase Console Sign-In Methods**:
   - Ensure **Google** sign-in is enabled under **Authentication -> Sign-in method**.
   - Enable **Email/Password** under **Authentication -> Sign-in method** so students and admins can also register/login via email and password.
4. **Run the full-stack server (port 3000)**:
   ```bash
   npm run dev
   ```
5. **Verify TypeScript, unit tests, and production bundle**:
   ```bash
   npm run lint
   npm test
   npm run build
   ```

---

## Cloudinary & Groq AI Environment Configuration

VidyaSetu keeps **all** private API keys strictly server-side (`process.env`). Never prefix secrets with `VITE_`.

| Variable | Purpose | Required |
| --- | --- | --- |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary Cloud Name for central media storage (`vidyasetu/<kind>/<year>`) | Recommended (falls back cleanly when omitted) |
| `CLOUDINARY_API_KEY` | Cloudinary API Key for server-signed direct uploads & deletion | Recommended |
| `CLOUDINARY_API_SECRET` | Cloudinary API Secret for SHA-1 upload signatures & signed asset delivery URLs | Recommended |
| `GROQ_API_KEY` | Groq Free API Key for AI Study Assistant, VidyaBot, Doubt Solver, Notes/Practice Gen, & OCR | Recommended |
| `GROQ_MODEL` | Groq text model alias (defaults to `llama-3.3-70b-versatile`) | Optional |

### Vercel Deployment

- **GitHub**: `.gitignore` excludes `node_modules/`, `dist/`, `.env*` (keeping `.env.example`), `.playwright-cli/`, and scratch files.
- **Vercel**: Connect the repository directly in Vercel (`npm run build` -> `dist/`, `/api/*` routed to `api/index.ts`).
- Add `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `GROQ_API_KEY`, and optional `GROQ_MODEL` inside **Vercel Project Settings -> Environment Variables**, then redeploy.
- Existing Firebase project files (`firebase-applet-config.json`, `firestore.rules`, `storage.rules`) remain untouched.

