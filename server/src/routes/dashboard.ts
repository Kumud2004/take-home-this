import { Router } from 'express';
import type { DatabaseClient } from '../db/client.js';
import { requireAuth } from '../auth/middleware.js';
import { ALL_STAGES } from '../domain/pipeline.js';

export function createDashboardRouter(db: DatabaseClient): Router {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/', async (req, res, next) => {
    try {
      const user = req.user!;
      const isInterviewer = user.role === 'interviewer';
      const scopeParams: unknown[] = isInterviewer ? [user.id] : [];
      const appScopeFilter = isInterviewer
        ? 'AND EXISTS (SELECT 1 FROM application_interviewers ai WHERE ai.application_id = a.id AND ai.user_id = $1)'
        : '';

      const headlinesRes = await db.query<{
        open_positions: number;
        active_applications: number;
        interviews_this_week: number;
        in_interview_stage: number;
        hires_this_month: number;
      }>(
        `SELECT
          (
            SELECT COUNT(*)::int FROM job_openings jo
            WHERE jo.status = 'open' AND jo.archived_at IS NULL
            ${
              isInterviewer
                ? 'AND EXISTS (SELECT 1 FROM applications a2 JOIN application_interviewers ai2 ON ai2.application_id = a2.id WHERE a2.job_opening_id = jo.id AND ai2.user_id = $1)'
                : ''
            }
          ) AS open_positions,
          COUNT(a.id) FILTER (
            WHERE a.stage IN ('Applied', 'Screening', 'Interview', 'Offer')
          )::int AS active_applications,
          COUNT(a.id) FILTER (
            WHERE a.stage <> 'Rejected'
              AND a.interview_scheduled_at >= date_trunc('week', NOW())
              AND a.interview_scheduled_at < date_trunc('week', NOW()) + INTERVAL '7 days'
          )::int AS interviews_this_week,
          COUNT(a.id) FILTER (WHERE a.stage = 'Interview')::int AS in_interview_stage,
          COUNT(a.id) FILTER (
            WHERE a.stage = 'Hired'
              AND a.stage_entered_at >= date_trunc('month', NOW())
              AND a.stage_entered_at < date_trunc('month', NOW()) + INTERVAL '1 month'
          )::int AS hires_this_month
         FROM applications a
         JOIN job_openings jo ON jo.id = a.job_opening_id
         WHERE jo.archived_at IS NULL ${appScopeFilter}`,
        scopeParams
      );

      const byOpeningRes = await db.query(
        `SELECT
          jo.id,
          jo.title,
          jo.department,
          jo.status,
          COUNT(a.id)::int AS total_count,
          COUNT(a.id) FILTER (WHERE a.stage IN ('Applied', 'Screening', 'Interview', 'Offer'))::int AS active_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Applied')::int AS applied,
          COUNT(a.id) FILTER (WHERE a.stage = 'Screening')::int AS screening,
          COUNT(a.id) FILTER (WHERE a.stage = 'Interview')::int AS interview,
          COUNT(a.id) FILTER (WHERE a.stage = 'Offer')::int AS offer,
          COUNT(a.id) FILTER (WHERE a.stage = 'Hired')::int AS hired,
          COUNT(a.id) FILTER (WHERE a.stage = 'Rejected')::int AS rejected
         FROM job_openings jo
         LEFT JOIN applications a ON a.job_opening_id = jo.id ${appScopeFilter}
         WHERE jo.archived_at IS NULL
         ${
           isInterviewer
             ? 'AND EXISTS (SELECT 1 FROM applications a_i JOIN application_interviewers ai_i ON ai_i.application_id = a_i.id WHERE a_i.job_opening_id = jo.id AND ai_i.user_id = $1)'
             : ''
         }
         GROUP BY jo.id
         ORDER BY active_count DESC, jo.title ASC`,
        scopeParams
      );

      const byStageRows = await db.query<{ stage: string; count: number }>(
        `SELECT a.stage, COUNT(*)::int AS count
         FROM applications a
         JOIN job_openings jo ON jo.id = a.job_opening_id
         WHERE jo.archived_at IS NULL ${appScopeFilter}
         GROUP BY a.stage`,
        scopeParams
      );
      const stageMap = new Map(byStageRows.rows.map((r) => [r.stage, r.count]));
      const byStage = ALL_STAGES.map((stage) => ({
        stage,
        count: stageMap.get(stage) ?? 0,
      }));

      // 13 weeks (approx 1 quarter) of weekly application counts, zero-filled
      const weeklyRes = await db.query<{ week_start: string; count: number }>(
        `WITH weeks AS (
           SELECT generate_series(
             date_trunc('week', NOW()) - INTERVAL '12 weeks',
             date_trunc('week', NOW()),
             INTERVAL '1 week'
           ) AS week_start
         ),
         scoped_apps AS (
           SELECT a.applied_at
           FROM applications a
           JOIN job_openings jo ON jo.id = a.job_opening_id
           WHERE 1=1 ${appScopeFilter}
         )
         SELECT
           to_char(w.week_start, 'YYYY-MM-DD') AS week_start,
           COUNT(sa.applied_at)::int AS count
         FROM weeks w
         LEFT JOIN scoped_apps sa
           ON date_trunc('week', sa.applied_at) = w.week_start
         GROUP BY w.week_start
         ORDER BY w.week_start ASC`,
        scopeParams
      );

      res.json({
        scope: isInterviewer ? 'interviewer' : 'all',
        headlines: headlinesRes.rows[0],
        byOpening: byOpeningRes.rows,
        byStage,
        weeklyApplications: weeklyRes.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
