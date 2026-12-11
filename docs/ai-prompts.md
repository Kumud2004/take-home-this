# AI Prompts

Below is a chronological record of how AI assistance was used during development, what was generated, and what had to be debugged or corrected.

## 1. Initial Architecture, Schema, and Pipeline Invariants

### Prompt
> Design a PostgreSQL schema and TypeScript domain module for a hiring pipeline supporting two roles (`recruiter`, `interviewer`), archivable job openings, applications with strict single-step advancement (`Applied -> Screening -> Interview -> Offer -> Hired`), rejection from any stage with reinstatement back to the exact prior stage, an immutable timeline including feedback, and stalled-stage alerts (>10 days) that return if a dismissed candidate advances and stalls again.

### What you got
A six-table PostgreSQL schema (`users`, `job_openings`, `applications`, `application_interviewers`, `application_events`, `alert_dismissals`), PL/pgSQL triggers preventing `UPDATE`/`DELETE` on `application_events`, and a `pipeline.ts` domain validation module.

### What you corrected
- Added a `chk_rejected_from_stage_consistency` table `CHECK` constraint so the database itself guarantees `rejected_from_stage` is never null when `stage = 'Rejected'` and always null otherwise.
- Replaced an initial `alert_dismissals(application_id, stage)` unique key with `(application_id, stage_version)` so reinstating back to the same stage name starts a fresh alert cycle rather than inheriting an old dismissal.

## 2. Express API Routes & Server-Side Querying

### Prompt
> Implement Express routes for openings, server-side searched/filtered/sorted/paginated applications, bulk advance/reject with per-candidate outcome reporting, CSV export of open applications, dashboard quarterly metrics, and stalled alerts with server-side RBAC enforcement.

### What you got
Route modules under `server/src/routes/` (`auth.ts`, `openings.ts`, `applications.ts`, `dashboard.ts`, `alerts.ts`) with Zod validation and transactional writes.

### What you corrected
- In `openings.ts`, an initial draft built conditional `LEFT JOIN` parameters dynamically, risking misaligned `$N` placeholders when `interviewer` scoping was active alongside `status` filters. Rewrote the parameter builder with explicit deterministic indexing (`interviewerParamIndex`).
- In `applications.ts`, ensured `GET /api/applications/export.csv` and `POST /api/applications/bulk-action` were registered *before* `GET /api/applications/:id` so Express did not treat `"export.csv"` as an integer `:id`. Added CSV formula-injection escaping (`=`, `+`, `-`, `@`).

## 3. React Frontend & Production Build Integration

### Prompt
> Build a clean React + Vite + Tailwind v4 interface covering login with demo accounts, dashboard with weekly quarterly bar chart, openings with archive toggle, candidates table with bulk action report modal and CSV export, candidate detail with stage stepper, panel assignment, and immutable timeline, and stalled alerts.

### What you got
All React pages under `client/src/pages/` plus `AuthContext` and `Layout` with live alert count badge.

### What you corrected
- **Wrong output #1 (`vite-env.d.ts` missing)**: `tsc -b` failed with `error TS2339: Property 'env' does not exist on type 'ImportMeta'` in `client/src/api/client.ts`. Added `client/src/vite-env.d.ts` with `/// <reference types="vite/client" />`.
- **Wrong output #2 (`schema.sql` and `PGLITE_DIR` in compiled `dist/`)**: `tsc` did not copy `src/db/schema.sql` into `dist/db/`, and `process.cwd()`-relative `PGLITE_DIR` differed depending on whether the server launched from `server/` or the repo root. Updated `server/package.json` build script to copy `schema.sql` and updated `server/src/db/client.ts` to resolve relative to `__dirname` with a fallback path lookup.
