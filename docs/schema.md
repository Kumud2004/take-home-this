# Schema

All schema DDL lives in `server/src/db/schema.sql` and runs identically against both PostgreSQL (`pg`) and local `@electric-sql/pglite`.

## Tables

### `users`
- `id`: `SERIAL PRIMARY KEY`
- `name`: `TEXT NOT NULL`
- `email`: `TEXT NOT NULL UNIQUE`
- `password_hash`: `TEXT NOT NULL`
- `role`: `TEXT NOT NULL CHECK (role IN ('recruiter', 'interviewer'))`
- `created_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`

### `job_openings`
- `id`: `SERIAL PRIMARY KEY`
- `title`: `TEXT NOT NULL`
- `department`: `TEXT NOT NULL`
- `description`: `TEXT NOT NULL DEFAULT ''`
- `status`: `TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed'))`
- `archived_at`: `TIMESTAMPTZ` (nullable; non-null hides the opening from default views without destroying its applications)
- `created_by`: `INTEGER NOT NULL REFERENCES users(id)`
- `created_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- `updated_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`

### `applications`
- `id`: `SERIAL PRIMARY KEY`
- `job_opening_id`: `INTEGER NOT NULL REFERENCES job_openings(id)`
- `candidate_name`: `TEXT NOT NULL`
- `candidate_email`: `TEXT NOT NULL`
- `source`: `TEXT NOT NULL`
- `notes`: `TEXT NOT NULL DEFAULT ''`
- `stage`: `TEXT NOT NULL DEFAULT 'Applied' CHECK (stage IN ('Applied', 'Screening', 'Interview', 'Offer', 'Hired', 'Rejected'))`
- `rejected_from_stage`: `TEXT CHECK (rejected_from_stage IS NULL OR rejected_from_stage IN ('Applied', 'Screening', 'Interview', 'Offer', 'Hired'))`
- `stage_version`: `INTEGER NOT NULL DEFAULT 1`
- `stage_entered_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- `interview_scheduled_at`: `TIMESTAMPTZ` (nullable)
- `applied_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- `updated_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- Table constraint `chk_rejected_from_stage_consistency`: `CHECK ((stage = 'Rejected' AND rejected_from_stage IS NOT NULL) OR (stage <> 'Rejected' AND rejected_from_stage IS NULL))`

### `application_interviewers`
- `application_id`: `INTEGER NOT NULL REFERENCES applications(id)`
- `user_id`: `INTEGER NOT NULL REFERENCES users(id)`
- `assigned_by`: `INTEGER REFERENCES users(id)`
- `assigned_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- `PRIMARY KEY (application_id, user_id)`

### `application_events`
- `id`: `SERIAL PRIMARY KEY`
- `application_id`: `INTEGER NOT NULL REFERENCES applications(id)`
- `event_type`: `TEXT NOT NULL CHECK (event_type IN ('created', 'stage_changed', 'rejected', 'reinstated', 'feedback_added', 'interviewer_assigned', 'interviewer_unassigned'))`
- `actor_id`: `INTEGER NOT NULL REFERENCES users(id)`
- `from_stage`: `TEXT`
- `to_stage`: `TEXT`
- `rating`: `INTEGER CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5))`
- `recommendation`: `TEXT CHECK (recommendation IS NULL OR recommendation IN ('strong_yes', 'yes', 'mixed', 'no'))`
- `comment`: `TEXT`
- `metadata`: `JSONB NOT NULL DEFAULT '{}'::jsonb`
- `created_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`

### `alert_dismissals`
- `id`: `SERIAL PRIMARY KEY`
- `application_id`: `INTEGER NOT NULL REFERENCES applications(id)`
- `stage_version`: `INTEGER NOT NULL`
- `dismissed_by`: `INTEGER NOT NULL REFERENCES users(id)`
- `dismissed_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- `UNIQUE (application_id, stage_version)`

## Relationships

- **One-to-many**:
  - `users (1) -> (N) job_openings` (`created_by`)
  - `job_openings (1) -> (N) applications` (`job_opening_id`) — every application belongs to exactly one job opening.
  - `applications (1) -> (N) application_events` (`application_id`)
  - `users (1) -> (N) application_events` (`actor_id`)
  - `applications (1) -> (N) alert_dismissals` (`application_id`)
- **Many-to-many**:
  - `applications (M) <-> (N) users` via `application_interviewers`, allowing any number of interviewers per application and an interviewer to be on panels across any number of applications and openings.

## Database vs. Application Constraints

- **Enforced by the database**:
  - Allowed enum values (`role`, `status`, `stage`, `event_type`, `rating`, `recommendation`) via `CHECK` constraints.
  - Foreign-key referential integrity across all tables (`ON DELETE` intentionally omitted on `applications` and `application_events` so history cannot cascade away).
  - Rejection state consistency (`chk_rejected_from_stage_consistency`) guaranteeing `rejected_from_stage` is always populated when `stage = 'Rejected'` and `NULL` otherwise.
  - Per-stage dismissal uniqueness (`UNIQUE (application_id, stage_version)`).
  - **Append-only immutability** via PL/pgSQL triggers (`trg_application_events_immutable` blocking `UPDATE` or `DELETE` on `application_events`, and `trg_applications_no_delete` blocking `DELETE` on `applications`). Even a direct SQL mutation outside the Express routes is rejected by Postgres.
- **Enforced by application code**:
  - **Sequential stage ordering** (`Applied -> Screening -> Interview -> Offer -> Hired`) and helpful error messages when skipping or reversing stages (`server/src/domain/pipeline.ts`). Keeping transition order in TypeScript allows returning specific, contextual 422 explanations (e.g., naming the expected next stage) rather than generic SQL trigger failures.
  - **Interviewer-only panel assignment** (`users.role === 'interviewer'`). Enforced in `PUT /api/applications/:id/interviewers` rather than a complex cross-table Postgres trigger.
  - **Row-level RBAC scoping** (interviewers only see/comment on assigned applications) and the **10-day stalled threshold** (`NOW() - INTERVAL '10 days'`).

## Deliberately Denormalised Fields

- `applications.stage`, `applications.rejected_from_stage`, `applications.stage_version`, and `applications.stage_entered_at` duplicate state that could theoretically be derived by replaying `application_events`. Denormalising these current-state fields onto `applications` lets server-side filtering, sorting, dashboard funnel counts, CSV export, and stalled-alert queries run as straightforward indexed SQL queries without lateral scans over the entire event log.

## What Would Break First at 100x the Data

At ~2,000+ applications and ~15,000+ events (100x the seeded demo scale), query latency would first degrade in three places:

1. **Leading-wildcard text search (`ILIKE '%...%'`)** on `candidate_name` and `candidate_email` in `GET /api/applications`: B-tree indexes do not accelerate `%term%` searches, causing sequential scans. Fix: add `pg_trgm` extension and GIN trigram indexes on `candidate_name` and `candidate_email`.
2. **Per-row `json_agg` subquery for interviewers** in `GET /api/applications` and full `COUNT(*)` pagination on large filtered sets: Fix: aggregate interviewers only for the paginated `LIMIT 10` IDs via a CTE, and move to keyset pagination or cached counts if totals exceed tens of thousands.
3. **Full-table dashboard aggregations** (`COUNT(*) FILTER (...)` across all non-archived applications and `generate_series` weekly join): Still fast at 100x (~tens of ms in Postgres), though at 1,000x it would warrant partial indexes on active stages and pre-aggregated weekly rollups.
