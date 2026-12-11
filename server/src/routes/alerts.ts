import { Router } from 'express';
import type { DatabaseClient } from '../db/client.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { STALLED_THRESHOLD_DAYS } from '../domain/pipeline.js';

export function createAlertsRouter(db: DatabaseClient): Router {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/count', async (req, res, next) => {
    try {
      if (req.user!.role !== 'recruiter') {
        res.json({ count: 0 });
        return;
      }

      const result = await db.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM applications a
         JOIN job_openings jo ON jo.id = a.job_opening_id
         WHERE jo.archived_at IS NULL
           AND a.stage IN ('Applied', 'Screening', 'Interview', 'Offer')
           AND a.stage_entered_at < NOW() - INTERVAL '${STALLED_THRESHOLD_DAYS} days'
           AND NOT EXISTS (
             SELECT 1 FROM alert_dismissals ad
             WHERE ad.application_id = a.id AND ad.stage_version = a.stage_version
           )`
      );

      res.json({ count: result.rows[0]?.count ?? 0 });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', requireRole('recruiter'), async (_req, res, next) => {
    try {
      const result = await db.query(
        `SELECT
          a.id AS application_id,
          a.candidate_name,
          a.candidate_email,
          a.stage,
          a.stage_version,
          a.stage_entered_at,
          a.job_opening_id,
          jo.title AS job_opening_title,
          jo.department AS job_opening_department,
          ROUND((EXTRACT(EPOCH FROM (NOW() - a.stage_entered_at)) / 86400.0)::numeric, 1)::float AS days_in_stage
         FROM applications a
         JOIN job_openings jo ON jo.id = a.job_opening_id
         WHERE jo.archived_at IS NULL
           AND a.stage IN ('Applied', 'Screening', 'Interview', 'Offer')
           AND a.stage_entered_at < NOW() - INTERVAL '${STALLED_THRESHOLD_DAYS} days'
           AND NOT EXISTS (
             SELECT 1 FROM alert_dismissals ad
             WHERE ad.application_id = a.id AND ad.stage_version = a.stage_version
           )
         ORDER BY a.stage_entered_at ASC`
      );

      res.json({
        thresholdDays: STALLED_THRESHOLD_DAYS,
        count: result.rows.length,
        alerts: result.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:applicationId/dismiss', requireRole('recruiter'), async (req, res, next) => {
    try {
      const applicationId = Number(req.params.applicationId);
      if (!Number.isInteger(applicationId) || applicationId <= 0) {
        res.status(400).json({ error: 'Invalid application ID' });
        return;
      }

      const appRes = await db.query<{
        id: number;
        stage: string;
        stage_version: number;
        is_stalled: boolean;
      }>(
        `SELECT
          a.id,
          a.stage,
          a.stage_version,
          (
            jo.archived_at IS NULL
            AND a.stage IN ('Applied', 'Screening', 'Interview', 'Offer')
            AND a.stage_entered_at < NOW() - INTERVAL '${STALLED_THRESHOLD_DAYS} days'
          ) AS is_stalled
         FROM applications a
         JOIN job_openings jo ON jo.id = a.job_opening_id
         WHERE a.id = $1`,
        [applicationId]
      );

      if (appRes.rows.length === 0) {
        res.status(404).json({ error: 'Application not found' });
        return;
      }

      const app = appRes.rows[0];
      if (!app.is_stalled) {
        res.status(422).json({ error: 'Application does not currently have an active stalled alert.' });
        return;
      }

      await db.query(
        `INSERT INTO alert_dismissals (application_id, stage_version, dismissed_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (application_id, stage_version) DO NOTHING`,
        [applicationId, app.stage_version, req.user!.id]
      );

      res.json({
        dismissed: true,
        applicationId,
        stageVersion: app.stage_version,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
