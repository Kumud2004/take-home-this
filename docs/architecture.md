# Architecture

## Moving Pieces and How They Communicate

TalentFlow is structured as a TypeScript monorepo with two workspaces (`client/` and `server/`) backed by PostgreSQL:

1. **Browser Client (`client/`)** — A React 19 + React Router + Tailwind CSS single-page application built with Vite. It stores the current session token and fetches JSON (and CSV blobs) from `/api/*` via a typed `apiFetch` wrapper (`client/src/api/client.ts`) sending both `credentials: 'include'` (HttpOnly cookie) and `Authorization: Bearer <token>`.
2. **API & Business-Logic Server (`server/`)** — A Node.js + Express + TypeScript HTTP server (`server/src/app.ts`). It handles:
   - JWT authentication and role-based access control (`server/src/auth/jwt.ts`, `server/src/auth/middleware.ts`)
   - Domain validation for pipeline transitions (`server/src/domain/pipeline.ts`)
   - REST routes under `/api/auth`, `/api/openings`, `/api/applications`, `/api/dashboard`, and `/api/alerts`
   - Static asset serving of `client/dist` with SPA fallback in production when `client/dist` exists
3. **Database Layer (`server/src/db/`)** — A unified `DatabaseClient` interface (`server/src/db/client.ts`) executing parameterized PostgreSQL queries (`$1`, `$2`, ...) and transactions. When `DATABASE_URL` is configured, it connects to managed PostgreSQL via `pg.Pool`; when `DATABASE_URL` is unset, it runs an embedded `@electric-sql/pglite` instance persisted to `data/pglite/` (or `memory://` in automated tests).

## Where Each Piece Runs

- **Local Development (`npm run dev`)**:
  - Vite dev server runs on `http://localhost:5173` and proxies `/api/*` requests to `http://localhost:4000`.
  - Express API runs on `http://localhost:4000` using local persisted PGlite (`data/pglite/`).
- **Production (Single-Service Free Tier, e.g., Render + Neon/Supabase)**:
  - Express runs as a Node web service serving both `/api/*` endpoints and the compiled `client/dist` static bundle from one origin (configured in `render.yaml`).
  - Managed PostgreSQL (Neon or Supabase) stores all persistent state via `DATABASE_URL`.
  - Alternatively, `client/` can deploy to Vercel and `server/` to Render with `VITE_API_URL` and `CORS_ORIGIN` configured.

## Representative Request Path End-to-End: Advancing a Candidate Stage

When a recruiter clicks **Advance to Interview** on a candidate currently in `Screening`:

1. **UI (`ApplicationDetailPage.tsx`)**: Disables action buttons and calls `apiFetch('/api/applications/3/stage', { method: 'PATCH', body: JSON.stringify({ targetStage: 'Interview' }) })`.
2. **Express Auth & RBAC (`middleware.ts`)**: `requireAuth(db)` extracts the JWT from the `Authorization` header or `hp_session` cookie, verifies its signature, and queries `users` to confirm the user still exists and load their current role. `requireRole('recruiter')` verifies `req.user.role === 'recruiter'` (interviewers are immediately rejected with `403 Forbidden`).
3. **Route Handler (`server/src/routes/applications.ts`)**: `PATCH /api/applications/:id/stage` opens a database transaction via `db.transaction(...)` and reads the current application row.
4. **Domain Validation (`server/src/domain/pipeline.ts`)**: `validateAdvance(app.stage, targetStage)` checks that the candidate is neither `Rejected` nor `Hired`, and that `targetStage` equals `getNextStage('Screening')` (`'Interview'`). If a caller tried to skip from `Screening` straight to `Offer`, `PipelineRuleError(422)` is thrown and the HTTP request returns `422` with an explanatory message.
5. **Database Mutation & Immutable Audit Log**: Inside the same transaction:
   - `UPDATE applications` sets `stage = 'Interview'`, increments `stage_version = stage_version + 1`, resets `stage_entered_at = NOW()`, and updates `updated_at = NOW()`.
   - `INSERT INTO application_events` appends a `stage_changed` record (`actor_id`, `from_stage = 'Screening'`, `to_stage = 'Interview'`). Because `stage_version` incremented, any prior dismissed stalled alert for `Screening` no longer suppresses future alerts in `Interview`.
6. **UI Refresh**: The API returns `{ application }`. The frontend re-fetches `GET /api/applications/3` to update the stage stepper and immutable timeline, and calls `refreshAlertCount()` (`GET /api/alerts/count`) so the navigation badge updates immediately.

## What I Decided *Not* to Build (and Why)

- **Public careers page and self-service candidate portal**: Out of scope for the internal recruiting & interview-panel coordination workflow; recruiters enter candidates directly with source tracking.
- **File upload / S3 resume parsing**: Storing binary PDFs adds external object-storage credentials and moderation surface without helping any of the 10 core pipeline/RBAC/analytics goals.
- **Email/Slack notifications or calendar OAuth**: Adds external SMTP/OAuth brittle points on free tiers; instead, stalled candidates surface immediately via the in-app alerts page and nav badge, and interviews track `interview_scheduled_at` directly.
- **Real-time WebSockets**: Recruiting teams and interviewers work cleanly with request-driven refreshes on mutations without maintaining stateful socket connections across sleeping free-tier dynos.
