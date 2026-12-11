# Work Plan

## Sessions & Sequencing

The build was structured into five focused work blocks, committed incrementally after each milestone:

1. **Session 1 — Workspace & Database Schema (~2h)**:
   - Scaffolded npm workspaces (`server/` and `client/`), TypeScript configs, Tailwind v4 + Vite setup, and `.env.example`.
   - Designed `server/src/db/schema.sql` with all 6 tables, `CHECK` constraints, indexes, and PL/pgSQL immutability triggers.
   - Built the dual Postgres (`pg`) / local `@electric-sql/pglite` adapter and a realistic deterministic seed script (`server/src/db/seed.ts`) covering recruiters, interviewers, active/closed/archived openings, stalled candidates, scheduled interviews this week, and monthly hires.

2. **Session 2 — Domain Rules, Auth, & Core API (~3.5h)**:
   - Implemented JWT auth + role-based middleware (`requireAuth`, `requireRole`).
   - Built `server/src/domain/pipeline.ts` to isolate stage transition, rejection, and exact-stage reinstatement validation.
   - Implemented all routes: `auth`, `openings` (with archive/restore and interviewer scoping), `applications` (server-side search/filter/sort/pagination, bulk advance/reject with per-candidate status report, CSV snapshot export, panel assignment, immutable timeline + feedback), `dashboard`, and `alerts`.

3. **Session 3 — Integration Test Suite (~1.5h)**:
   - Built `server/tests/api.test.ts` using `node:test` against an ephemeral HTTP server and in-memory PGlite, asserting all 10 goals including 403 RBAC denials, illegal stage-skip 422s, exact-stage reinstatement, DB-trigger immutability, bulk mixed-eligibility reports, and alert dismissal + reappearance after advancing.

4. **Session 4 — React Frontend (~3.5h)**:
   - Implemented auth context, sidebar shell with live stalled-alert badge, login screen with one-click demo accounts, dashboard with KPIs + stage breakdown + 13-week quarterly chart, openings management (with archived toggle), server-paginated candidates table (with bulk action report modal & CSV download), candidate detail page (stage stepper, panel manager, feedback form, immutable timeline), and alerts center.

5. **Session 5 — End-to-End Verification, Deployment Config, & Docs (~1.5h)**:
   - Verified production build (`npm run build`), probed the combined Express + Vite SPA production server (`server/dist/index.js`), fixed `schema.sql` build copying and `PGLITE_DIR` relative path resolution, added `render.yaml` and `DEPLOYMENT.md`, and completed `docs/` and `SUBMISSION.md`.

## Order Rationale

Database schema and domain rules came first because Goals 4, 5, 9, and 10 depend on airtight invariants (immutability triggers, `rejected_from_stage` consistency, `stage_version` tracking, and server-side RBAC). Locking those behind automated integration tests before writing any UI meant the React layer only had to render verified contracts.

## Estimated vs. Actual Effort

- **Estimated**: ~12 hours total across 5 sessions.
- **Actual**: ~12 hours (backend schema/API/tests went slightly faster than estimated thanks to PGlite removing local DB setup friction; frontend modals, CSV download, and production packaging edge cases took slightly longer).

## What Was Cut

All 10 required goals were implemented and verified. All optional stretch items (public careers page, offer letter generator, email digests, self-service scheduling links) were intentionally left out to keep the 10 core workflows clean and thoroughly tested.
