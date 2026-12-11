# Submission

Fill this in and commit it. This is the first file we open.

## Links

- **GitHub repository:** `<ADD YOUR PUBLIC GITHUB REPO URL BEFORE SUBMITTING>`
- **Live application:** `<ADD YOUR DEPLOYED RENDER/VERCEL URL BEFORE SUBMITTING>`

## Notes for the reviewer

- **Demo convenience:** The login page includes one-click buttons for every seeded Recruiter and Interviewer account (all share password `Pipeline123!`).
- **Hosting note:** When deployed on a free tier (such as Render + Neon/Supabase; see `DEPLOYMENT.md` and `render.yaml`), the first request after idle may take 30–60 seconds while the container wakes up. On first boot against a fresh database, the server automatically runs `schema.sql` migrations and seeds the demo dataset.
- **Local run:** `npm install && npm run dev` starts both the API (`:4000`) and React client (`:5173`) immediately using embedded persisted PostgreSQL (`@electric-sql/pglite`) with zero external database setup required.

## Demo credentials

| Role | Email | Password |
|------|-------|----------|
| Recruiter (Sarah Chen) | `sarah.chen@talentflow.io` | `Pipeline123!` |
| Recruiter (Marcus Reed) | `marcus.reed@talentflow.io` | `Pipeline123!` |
| Interviewer (Elena Vance) | `elena.vance@talentflow.io` | `Pipeline123!` |
| Interviewer (David Kim) | `david.kim@talentflow.io` | `Pipeline123!` |
| Interviewer (Priya Patel) | `priya.patel@talentflow.io` | `Pipeline123!` |

## Stack

| Layer | What you used | Why |
|-------|---------------|-----|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Lucide | Fast, strongly-typed SPA with clean responsive UI and minimal bundle size |
| Backend | Node.js, Express, TypeScript, Zod, JWT + bcryptjs | Straightforward REST + RBAC enforcement with shared TypeScript types and fast iteration |
| Database | PostgreSQL (`pg` in production, `@electric-sql/pglite` locally & in tests) | Single SQL dialect everywhere including `CHECK` constraints, CTEs, and PL/pgSQL immutability triggers |
| Hosting | Single-service Node web app (`render.yaml`) + managed Postgres (Neon/Supabase) | Free-tier friendly; Express serves both `/api/*` and built `client/dist` SPA from one origin |

## Goal checklist

Mark each honestly. Partial is fine — say what is partial.

| # | Goal | Status | Notes |
|---|------|--------|-------|
| 1 | Accounts and roles (`recruiter` & `interviewer`, server-enforced RBAC) | Done | JWT + DB role check on every route; interviewers receive 403 on mutations and unassigned candidates |
| 2 | Job openings (CRUD, open/closed status, archive/restore without destroying apps) | Done | Archived openings hidden from default views, toggleable via "Show archived", applications preserved |
| 3 | Applications inside job openings (1 opening per app, create/edit, opening view) | Done | Dedicated opening detail view + create/edit modals |
| 4 | Pipeline with rules (1-stage advance, reject from any stage, reinstate to exact prior stage, illegal skips blocked) | Done | Enforced in `pipeline.ts` + DB constraint `chk_rejected_from_stage_consistency`; returns HTTP 422 with reason |
| 5 | Interview panel (M:N assignment, interviewer role enforced, interviewer list) | Done | `PUT /api/applications/:id/interviewers` rejects recruiters with HTTP 422 |
| 6 | Finding candidates (server-side search, filters, sorting, pagination with total count) | Done | All filtering, sorting (`applied_at`, `stage`, `updated_at`), and pagination run in SQL |
| 7 | Acting on many candidates at once (bulk advance/reject per-candidate report + CSV export) | Done | Bulk action returns per-candidate `succeeded`/`refused` reasons; `/api/applications/export.csv` exports open pipeline |
| 8 | Dashboard (open positions, active apps, interviews this week, hires this month, breakdowns, weekly chart) | Done | Includes 13-week zero-filled weekly chart and interviewer-scoped view for interviewer accounts |
| 9 | History you cannot rewrite (immutable timeline with stage moves, rejections, reinstatements, feedback) | Done | No update/delete endpoints + PL/pgSQL `BEFORE UPDATE OR DELETE` trigger on `application_events` |
| 10 | Stalled-application alerts (>10 days in stage, nav badge, dismissible, returns if stalled after advancing) | Done | Tracked via `stage_version` + `alert_dismissals(application_id, stage_version)` |

## How much time did you actually spend?

Approximately 12 hours across schema/API design, automated integration testing, React frontend implementation, production build verification, and architecture/decision documentation.

## What would you do next, with another 12 hours?

- Add Playwright browser end-to-end tests alongside the existing API integration test suite (`server/tests/api.test.ts`).
- Add `pg_trgm` GIN indexes and CTE-scoped interviewer aggregation for higher scale (100x+ applications).
- Add structured interview scorecards per pipeline stage and a source-of-hire conversion report.

## What are you least happy with in this codebase, and why?

- `server/src/routes/applications.ts` is ~570 lines handling search, CSV export, bulk actions, stage transitions, panel updates, and feedback in one file; splitting stage-transition/bulk services into a dedicated `applicationService.ts` would keep route handlers thinner.
- Similarly, there are no Playwright browser-UI tests yet — only API-level integration tests (`server/tests/api.test.ts`) and a production server smoke check — so UI interactions rely on manual verification and TypeScript strict checking.
