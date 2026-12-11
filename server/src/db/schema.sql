CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('recruiter', 'interviewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS job_openings (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  department TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  archived_at TIMESTAMPTZ,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS applications (
  id SERIAL PRIMARY KEY,
  job_opening_id INTEGER NOT NULL REFERENCES job_openings(id),
  candidate_name TEXT NOT NULL,
  candidate_email TEXT NOT NULL,
  source TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'Applied'
    CHECK (stage IN ('Applied', 'Screening', 'Interview', 'Offer', 'Hired', 'Rejected')),
  rejected_from_stage TEXT
    CHECK (rejected_from_stage IS NULL OR rejected_from_stage IN ('Applied', 'Screening', 'Interview', 'Offer', 'Hired')),
  stage_version INTEGER NOT NULL DEFAULT 1,
  stage_entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  interview_scheduled_at TIMESTAMPTZ,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_rejected_from_stage_consistency CHECK (
    (stage = 'Rejected' AND rejected_from_stage IS NOT NULL)
    OR (stage <> 'Rejected' AND rejected_from_stage IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS application_interviewers (
  application_id INTEGER NOT NULL REFERENCES applications(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  assigned_by INTEGER REFERENCES users(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (application_id, user_id)
);

CREATE TABLE IF NOT EXISTS application_events (
  id SERIAL PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id),
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'created',
      'stage_changed',
      'rejected',
      'reinstated',
      'feedback_added',
      'interviewer_assigned',
      'interviewer_unassigned'
    )
  ),
  actor_id INTEGER NOT NULL REFERENCES users(id),
  from_stage TEXT,
  to_stage TEXT,
  rating INTEGER CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  recommendation TEXT CHECK (
    recommendation IS NULL OR recommendation IN ('strong_yes', 'yes', 'mixed', 'no')
  ),
  comment TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS alert_dismissals (
  id SERIAL PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id),
  stage_version INTEGER NOT NULL,
  dismissed_by INTEGER NOT NULL REFERENCES users(id),
  dismissed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (application_id, stage_version)
);

CREATE INDEX IF NOT EXISTS idx_job_openings_status_archived
  ON job_openings (status, archived_at);

CREATE INDEX IF NOT EXISTS idx_applications_opening_stage
  ON applications (job_opening_id, stage);

CREATE INDEX IF NOT EXISTS idx_applications_stage_entered
  ON applications (stage, stage_entered_at);

CREATE INDEX IF NOT EXISTS idx_applications_applied_at
  ON applications (applied_at DESC);

CREATE INDEX IF NOT EXISTS idx_applications_updated_at
  ON applications (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_interviewers_user
  ON application_interviewers (user_id);

CREATE INDEX IF NOT EXISTS idx_app_events_app_created
  ON application_events (application_id, created_at ASC, id ASC);

CREATE OR REPLACE FUNCTION prevent_timeline_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'application_events is immutable and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_application_events_immutable ON application_events;
CREATE TRIGGER trg_application_events_immutable
  BEFORE UPDATE OR DELETE ON application_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_timeline_mutation();

CREATE OR REPLACE FUNCTION prevent_application_delete()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'applications cannot be deleted; mark as Rejected instead';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_applications_no_delete ON applications;
CREATE TRIGGER trg_applications_no_delete
  BEFORE DELETE ON applications
  FOR EACH ROW
  EXECUTE FUNCTION prevent_application_delete();
