# Decisions

## Decision 1: PostgreSQL everywhere via `pg` + `@electric-sql/pglite`

- **Chose:** A thin `DatabaseClient` wrapper that connects to `pg.Pool` when `DATABASE_URL` is set, and automatically runs `@electric-sql/pglite` (WebAssembly Postgres persisted to `data/pglite/` or `memory://` in tests) when `DATABASE_URL` is unset.
- **Rejected:** Using SQLite locally (`better-sqlite3` / `node:sqlite`) and PostgreSQL in production, or requiring every reviewer/developer to install local Postgres.
- **Why:** Maintaining two SQL dialects (`$1` vs `?`, `ILIKE` vs `LIKE`, `date_trunc`, `FILTER (WHERE ...)`, and PL/pgSQL triggers) invites bugs that only show up after deployment. PGlite runs real PostgreSQL in-process with zero native compilation issues on Windows and zero setup steps.

## Decision 2: Unifying interviewer feedback into `application_events` (Reversed)

- **Chose:** Storing interviewer feedback directly as `'feedback_added'` rows in `application_events`, with optional `rating` and `recommendation` columns alongside `comment`.
- **Rejected:** Creating a separate `interview_feedback` table and merging two tables in application code when rendering the timeline.
- **Why:** Goal 9 explicitly states that feedback is part of the immutable timeline and nothing in it can be edited or deleted. Putting feedback in the same table means it shares the exact same PL/pgSQL `BEFORE UPDATE OR DELETE` immutability trigger, chronological ordering (`created_at ASC, id ASC`), and actor attribution.
- **Later reversed:** My initial schema draft planned a separate `interview_feedback` table with a foreign key to `applications`. I reversed that before writing `schema.sql` once I realized merging two tables in SQL/JS would create duplicate immutability triggers and complicate timeline ordering.

## Decision 3: Tracking stalled alert dismissals with a monotonic `stage_version` integer

- **Chose:** Incrementing `applications.stage_version` on every stage change, rejection, or reinstatement, and storing `(application_id, stage_version)` in `alert_dismissals`.
- **Rejected:** Storing `(application_id, stage)` in `alert_dismissals`, or adding a `dismissed_at` boolean/timestamp column directly on `applications`.
- **Why:** Goal 10 requires that if a candidate's alert is dismissed, and the candidate later advances and stalls in the new stage, the alert returns. A boolean on `applications` would fail to clear reliably or lose dismissal audit info; `(application_id, stage)` would break if a candidate was rejected from `Screening`, reinstated back to `Screening`, and stalled there again. Keying dismissals on `stage_version` guarantees every stage entry gets its own clean alert lifecycle.

## Decision 4: Dual-transport JWT authentication (HttpOnly cookie + Bearer header)

- **Chose:** Issuing a signed JWT on `/api/auth/login` both as an `HttpOnly` cookie (`hp_session`) and in the JSON response body (`token`), with `requireAuth` accepting either `Authorization: Bearer` or the cookie.
- **Rejected:** Cookie-only sessions or `localStorage` Bearer-only auth.
- **Why:** Cookie-only auth frequently breaks on free-tier split deployments (e.g., Vercel frontend calling Render backend across different domains with strict third-party cookie blocking), while Bearer-only auth fails for direct browser `<a href>` downloads unless handled via JS blobs. Supporting both makes same-origin production deployments, split CORS deployments, and automated `fetch` tests work seamlessly.

## Decision 5: Resolving local PGlite storage relative to module path instead of `process.cwd()` (Reversed)

- **Chose:** Resolving the default `data/pglite` folder relative to `import.meta.url` (`__dirname`) in `server/src/db/client.ts`.
- **Rejected:** Resolving `path.resolve(process.cwd(), '..', 'data', 'pglite')`.
- **Why:** Depending on `process.cwd()` caused `npm --workspace=server run start` (cwd = `server/`) and `node server/dist/index.js` (cwd = repo root) to read/write different data directories.
- **Later reversed:** I initially wrote `path.resolve(process.cwd(), '..', 'data', 'pglite')` assuming scripts would always run from inside `server/`. When running the combined production server from the repository root during end-to-end verification, I caught the path mismatch and reversed it to resolve relative to `__dirname` (alongside copying `schema.sql` into `dist/db/`).

## Decision 6: Enforcing stage-transition order in TypeScript domain functions rather than SQL triggers

- **Chose:** Keeping `validateAdvance`, `validateReject`, and `validateReinstate` in `server/src/domain/pipeline.ts` while keeping structural invariants (`chk_rejected_from_stage_consistency`, `CHECK` constraints, and immutability triggers) in PostgreSQL.
- **Rejected:** Putting stage-transition state machine triggers inside PostgreSQL PL/pgSQL.
- **Why:** Goal 4 requires rejecting illegal stage skips with a clear human-readable explanation of why (e.g., *"cannot skip from Screening straight to Offer... next valid stage is Interview"*). Domain code in TypeScript is easier to unit-test, produces structured HTTP 422 responses, and cleanly drives per-candidate refusal reasons in bulk actions.
