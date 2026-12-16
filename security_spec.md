# Security Rules Verification Specification

## 1. Data Invariants
1. Only Class `10` and Class `12` are permitted across `classes`, `streams`, `subjects`, `chapters`, `notes`, `pyqs`, `question_papers`, `audio_content`, and `students`.
2. Unauthenticated users and students can NEVER read unpublished (`draft`, `review`, `archived`) curriculum items or unverified (`pending_review`, `rejected`) PYQs/question papers.
3. Students can NEVER access `admins` or `admin_activity_logs`, list other students' `students` records, or modify their own `accountStatus`.
4. Admin audit logs (`admin_activity_logs`) are strictly append-only (`update` and `delete` always denied).
5. All IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars) and all timestamps (`createdAt`, `updatedAt`) enforce `request.time`.
6. Every write enforces strict allowlisted keys (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly(...)` on update) to block shadow fields and privilege escalation.

7. `integration_registry` and `integration_activity_logs` are readable only by verified active admins (`isAdmin()`). Global enablement, module RBAC matrix, and customSettings updates require `isPlatformAdmin()`, while `integration_activity_logs` is strictly append-only (`update` and `delete` denied).

## 2. Dirty Dozen Attack Vectors (Expected: PERMISSION_DENIED)
1. Student attempts `create` in `/admins/{uid}` to grant self admin privileges -> DENIED (`isAdmin()` false).
2. Student attempts `update` on `/students/{uid}` setting `accountStatus: "active"` after suspension -> DENIED (`affectedKeys().hasOnly` blocks `accountStatus`).
3. Student attempts `list` on `/students` -> DENIED (`allow list: if isAdmin()`).
4. Unauthenticated user attempts `get` on `/notes/{id}` where `status == "draft"` -> DENIED (`resource.data.status == 'published'` false).
5. Unauthenticated user attempts `list` on `/pyqs` with `verificationStatus == "pending_review"` -> DENIED.
6. Non-admin attempts `create` on `/boards/{id}` with valid schema -> DENIED.
7. Admin attempts shadow field injection `{ code: "X", ..., isSuperSecret: true }` -> DENIED (`keys().hasOnly(...)` fails).
8. Admin attempts invalid `classLevel: 9` in `/subjects/{id}` -> DENIED (`data.classLevel in [10, 12]` fails).
9. Admin attempts to `publish` an unverified PYQ (`verificationStatus: "pending_review", status: "published"`) -> DENIED (publish invariant).
10. Admin attempts `update` or `delete` on `/admin_activity_logs/{id}` -> DENIED (`allow update, delete: if false`).
11. Unauthenticated caller attempts `get` on `/admin_activity_logs/{id}` -> DENIED.
12. Spoofed admin email with `email_verified: false` attempts admin write -> DENIED (`request.auth.token.email_verified == true` required).
13. Student or unauthenticated user attempts `get`/`list`/`write` on `ai_admin_config`, `ai_admin_tasks`, `ai_admin_audit_logs`, or `content_revisions` -> DENIED (`isAdmin()` / `isContentEditor()` required).
14. Reviewer or content manager attempts `create`/`update` on `ai_admin_config` to escalate AI permissions -> DENIED (`isPlatformAdmin()` required).
15. Admin attempts `update` or `delete` on `ai_admin_audit_logs` or `content_revisions` -> DENIED (`allow update, delete: if false`).
16. Admin attempts shadow field injection on `ai_admin_tasks` or `ai_admin_config` -> DENIED (`keys().hasOnly(...)` fails).
17. Student or unauthenticated user attempts `get`/`list`/`write` on `integration_registry` or `integration_activity_logs` -> DENIED (`isAdmin()` required).
18. Reviewer or content manager attempts to toggle `enabled` or `allowedModules` in `integration_registry` -> DENIED (`isPlatformAdmin()` required for policy changes).
19. Admin attempts `update` or `delete` on `integration_activity_logs/{id}` -> DENIED (`allow update, delete: if false`).
20. Admin attempts shadow field injection (e.g. `rawOAuthToken: "..."`) in `integration_registry` or `integration_activity_logs` -> DENIED (`keys().hasOnly(...)` fails).

