import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseClient } from '../db/client.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import {
  ALL_STAGES,
  APPLICATION_SOURCES,
  PipelineRuleError,
  STALLED_THRESHOLD_DAYS,
  validateAdvance,
  validateReinstate,
  validateReject,
  type ApplicationStage,
} from '../domain/pipeline.js';

const createApplicationSchema = z.object({
  jobOpeningId: z.coerce.number().int().positive(),
  candidateName: z.string().trim().min(2, 'Candidate name is required'),
  candidateEmail: z.string().trim().email('Valid candidate email is required'),
  source: z.string().trim().min(1, 'Source is required'),
  notes: z.string().trim().default(''),
  interviewScheduledAt: z.string().datetime().nullable().optional(),
});

const updateApplicationSchema = z.object({
  candidateName: z.string().trim().min(2).optional(),
  candidateEmail: z.string().trim().email().optional(),
  source: z.string().trim().min(1).optional(),
  notes: z.string().trim().optional(),
  interviewScheduledAt: z.string().datetime().nullable().optional(),
});

const stageMoveSchema = z.object({
  targetStage: z.string().optional(),
  interviewScheduledAt: z.string().datetime().nullable().optional(),
});

const reasonSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

const assignInterviewersSchema = z.object({
  interviewerIds: z.array(z.coerce.number().int().positive()),
});

const feedbackSchema = z.object({
  comment: z.string().trim().min(2, 'Feedback comment is required'),
  rating: z.coerce.number().int().min(1).max(5).nullable().optional(),
  recommendation: z.enum(['strong_yes', 'yes', 'mixed', 'no']).nullable().optional(),
});

const bulkActionSchema = z.object({
  applicationIds: z.array(z.coerce.number().int().positive()).min(1, 'Select at least one application'),
  action: z.enum(['advance', 'reject']),
  reason: z.string().trim().max(1000).optional(),
});

interface AppRow {
  id: number;
  job_opening_id: number;
  candidate_name: string;
  candidate_email: string;
  source: string;
  notes: string;
  stage: ApplicationStage;
  rejected_from_stage: string | null;
  stage_version: number;
  stage_entered_at: string;
  interview_scheduled_at: string | null;
  applied_at: string;
  updated_at: string;
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function createApplicationsRouter(db: DatabaseClient): Router {
  const router = Router();
  router.use(requireAuth(db));

  // Server-side search, filter, sort, and pagination (Goal 6)
  router.get('/', async (req, res, next) => {
    try {
      const user = req.user!;
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const jobOpeningId = req.query.jobOpeningId ? Number(req.query.jobOpeningId) : null;
      const stage = typeof req.query.stage === 'string' ? req.query.stage.trim() : '';
      const source = typeof req.query.source === 'string' ? req.query.source.trim() : '';
      const includeArchived = req.query.includeArchived === 'true';
      const stalledOnly = req.query.stalledOnly === 'true';

      const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'updated_at';
      const sortDirRaw = typeof req.query.sortDir === 'string' ? req.query.sortDir : 'desc';
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 15));

      const conditions: string[] = [];
      const params: unknown[] = [];
      let p = 1;

      if (user.role === 'interviewer') {
        conditions.push(
          `EXISTS (SELECT 1 FROM application_interviewers ai_u WHERE ai_u.application_id = a.id AND ai_u.user_id = $${p++})`
        );
        params.push(user.id);
      }

      if (!includeArchived && !jobOpeningId) {
        conditions.push('jo.archived_at IS NULL');
      }

      if (q.length > 0) {
        conditions.push(`(a.candidate_name ILIKE $${p} OR a.candidate_email ILIKE $${p})`);
        params.push(`%${q}%`);
        p++;
      }

      if (jobOpeningId !== null && Number.isInteger(jobOpeningId) && jobOpeningId > 0) {
        conditions.push(`a.job_opening_id = $${p++}`);
        params.push(jobOpeningId);
      }

      if (stage.length > 0) {
        if (!ALL_STAGES.includes(stage as ApplicationStage)) {
          res.status(400).json({ error: `Invalid stage filter "${stage}"` });
          return;
        }
        conditions.push(`a.stage = $${p++}`);
        params.push(stage);
      }

      if (source.length > 0) {
        conditions.push(`a.source = $${p++}`);
        params.push(source);
      }

      if (stalledOnly) {
        conditions.push(
          `a.stage IN ('Applied', 'Screening', 'Interview', 'Offer')
           AND a.stage_entered_at < NOW() - INTERVAL '${STALLED_THRESHOLD_DAYS} days'
           AND jo.archived_at IS NULL`
        );
      }

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const dir = sortDirRaw === 'asc' ? 'ASC' : 'DESC';

      let orderSql = `a.updated_at ${dir}, a.id DESC`;
      if (sortByRaw === 'applied_at') {
        orderSql = `a.applied_at ${dir}, a.id DESC`;
      } else if (sortByRaw === 'stage') {
        orderSql = `
          CASE a.stage
            WHEN 'Applied' THEN 1
            WHEN 'Screening' THEN 2
            WHEN 'Interview' THEN 3
            WHEN 'Offer' THEN 4
            WHEN 'Hired' THEN 5
            WHEN 'Rejected' THEN 6
            ELSE 99
          END ${dir}, a.updated_at DESC
        `;
      }

      const countRes = await db.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total
         FROM applications a
         JOIN job_openings jo ON jo.id = a.job_opening_id
         ${whereSql}`,
        params
      );
      const total = countRes.rows[0]?.total ?? 0;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);
      const offset = (safePage - 1) * pageSize;

      const listParams = [...params, pageSize, offset];
      const itemsRes = await db.query(
        `SELECT
          a.*,
          jo.title AS job_opening_title,
          jo.department AS job_opening_department,
          jo.status AS job_opening_status,
          jo.archived_at AS job_opening_archived_at,
          ROUND((EXTRACT(EPOCH FROM (NOW() - a.stage_entered_at)) / 86400.0)::numeric, 1)::float AS days_in_stage,
          (
            a.stage IN ('Applied', 'Screening', 'Interview', 'Offer')
            AND jo.archived_at IS NULL
            AND a.stage_entered_at < NOW() - INTERVAL '${STALLED_THRESHOLD_DAYS} days'
            AND NOT EXISTS (
              SELECT 1 FROM alert_dismissals ad
              WHERE ad.application_id = a.id AND ad.stage_version = a.stage_version
            )
          ) AS has_active_alert,
          COALESCE(
            (
              SELECT json_agg(
                json_build_object('id', u.id, 'name', u.name, 'email', u.email)
                ORDER BY u.name ASC
              )
              FROM application_interviewers ai
              JOIN users u ON u.id = ai.user_id
              WHERE ai.application_id = a.id
            ),
            '[]'::json
          ) AS interviewers
         FROM applications a
         JOIN job_openings jo ON jo.id = a.job_opening_id
         ${whereSql}
         ORDER BY ${orderSql}
         LIMIT $${p++} OFFSET $${p++}`,
        listParams
      );

      res.json({
        items: itemsRes.rows,
        total,
        page: safePage,
        pageSize,
        totalPages,
        sources: APPLICATION_SOURCES,
      });
    } catch (err) {
      next(err);
    }
  });

  // Export CSV snapshot of open pipeline applications (Goal 7)
  router.get('/export.csv', requireRole('recruiter'), async (_req, res, next) => {
    try {
      const result = await db.query<{
        id: number;
        candidate_name: string;
        candidate_email: string;
        job_opening_title: string;
        job_opening_department: string;
        stage: string;
        source: string;
        applied_at: string;
        stage_entered_at: string;
        days_in_stage: number;
        interview_scheduled_at: string | null;
        updated_at: string;
        interviewer_names: string;
      }>(
        `SELECT
          a.id,
          a.candidate_name,
          a.candidate_email,
          jo.title AS job_opening_title,
          jo.department AS job_opening_department,
          a.stage,
          a.source,
          a.applied_at,
          a.stage_entered_at,
          ROUND((EXTRACT(EPOCH FROM (NOW() - a.stage_entered_at)) / 86400.0)::numeric, 1)::float AS days_in_stage,
          a.interview_scheduled_at,
          a.updated_at,
          COALESCE(
            (
              SELECT string_agg(u.name, '; ' ORDER BY u.name ASC)
              FROM application_interviewers ai
              JOIN users u ON u.id = ai.user_id
              WHERE ai.application_id = a.id
            ),
            ''
          ) AS interviewer_names
         FROM applications a
         JOIN job_openings jo ON jo.id = a.job_opening_id
         WHERE jo.archived_at IS NULL
           AND a.stage IN ('Applied', 'Screening', 'Interview', 'Offer')
         ORDER BY jo.title ASC,
           CASE a.stage
             WHEN 'Applied' THEN 1
             WHEN 'Screening' THEN 2
             WHEN 'Interview' THEN 3
             WHEN 'Offer' THEN 4
           END ASC,
           a.applied_at ASC`
      );

      const header = [
        'Application ID',
        'Candidate Name',
        'Candidate Email',
        'Job Opening',
        'Department',
        'Current Stage',
        'Source',
        'Applied Date',
        'Stage Entered Date',
        'Days In Stage',
        'Interview Scheduled',
        'Assigned Interviewers',
        'Last Updated',
      ];

      const lines = [header.map(escapeCsvCell).join(',')];
      for (const r of result.rows) {
        lines.push(
          [
            r.id,
            r.candidate_name,
            r.candidate_email,
            r.job_opening_title,
            r.job_opening_department,
            r.stage,
            r.source,
            new Date(r.applied_at).toISOString(),
            new Date(r.stage_entered_at).toISOString(),
            r.days_in_stage,
            r.interview_scheduled_at ? new Date(r.interview_scheduled_at).toISOString() : '',
            r.interviewer_names,
            new Date(r.updated_at).toISOString(),
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="pipeline-snapshot.csv"');
      res.send(lines.join('\r\n'));
    } catch (err) {
      next(err);
    }
  });

  // Bulk advance or reject with per-candidate status report (Goal 7)
  router.post('/bulk-action', requireRole('recruiter'), async (req, res, next) => {
    try {
      const parsed = bulkActionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid bulk action payload' });
        return;
      }

      const uniqueIds = Array.from(new Set(parsed.data.applicationIds));
      const { action, reason } = parsed.data;
      const actorId = req.user!.id;

      const results = await db.transaction(async (tx) => {
        const outcome: Array<{
          applicationId: number;
          candidateName: string | null;
          status: 'succeeded' | 'refused';
          previousStage: string | null;
          newStage: string | null;
          reason: string;
        }> = [];

        for (const appId of uniqueIds) {
          const appRes = await tx.query<AppRow>(
            'SELECT * FROM applications WHERE id = $1',
            [appId]
          );

          if (appRes.rows.length === 0) {
            outcome.push({
              applicationId: appId,
              candidateName: null,
              status: 'refused',
              previousStage: null,
              newStage: null,
              reason: 'Application not found.',
            });
            continue;
          }

          const app = appRes.rows[0];
          try {
            if (action === 'advance') {
              const nextStage = validateAdvance(app.stage);
              await tx.query(
                `UPDATE applications
                 SET stage = $1,
                     stage_version = stage_version + 1,
                     stage_entered_at = NOW(),
                     updated_at = NOW()
                 WHERE id = $2`,
                [nextStage, app.id]
              );
              await tx.query(
                `INSERT INTO application_events (application_id, event_type, actor_id, from_stage, to_stage)
                 VALUES ($1, 'stage_changed', $2, $3, $4)`,
                [app.id, actorId, app.stage, nextStage]
              );
              outcome.push({
                applicationId: app.id,
                candidateName: app.candidate_name,
                status: 'succeeded',
                previousStage: app.stage,
                newStage: nextStage,
                reason: `Advanced from ${app.stage} to ${nextStage}.`,
              });
            } else {
              validateReject(app.stage);
              await tx.query(
                `UPDATE applications
                 SET stage = 'Rejected',
                     rejected_from_stage = $1,
                     stage_version = stage_version + 1,
                     stage_entered_at = NOW(),
                     interview_scheduled_at = NULL,
                     updated_at = NOW()
                 WHERE id = $2`,
                [app.stage, app.id]
              );
              await tx.query(
                `INSERT INTO application_events (application_id, event_type, actor_id, from_stage, to_stage, comment)
                 VALUES ($1, 'rejected', $2, $3, 'Rejected', $4)`,
                [app.id, actorId, app.stage, reason ?? null]
              );
              outcome.push({
                applicationId: app.id,
                candidateName: app.candidate_name,
                status: 'succeeded',
                previousStage: app.stage,
                newStage: 'Rejected',
                reason: `Rejected from ${app.stage}.`,
              });
            }
          } catch (err) {
            if (err instanceof PipelineRuleError) {
              outcome.push({
                applicationId: app.id,
                candidateName: app.candidate_name,
                status: 'refused',
                previousStage: app.stage,
                newStage: null,
                reason: err.message,
              });
            } else {
              throw err;
            }
          }
        }

        return outcome;
      });

      const succeeded = results.filter((r) => r.status === 'succeeded').length;
      res.json({
        summary: {
          total: results.length,
          succeeded,
          refused: results.length - succeeded,
        },
        results,
      });
    } catch (err) {
      next(err);
    }
  });

  // Create application (Goal 3)
  router.post('/', requireRole('recruiter'), async (req, res, next) => {
    try {
      const parsed = createApplicationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
        return;
      }

      const data = parsed.data;
      const openingRes = await db.query<{
        id: number;
        status: string;
        archived_at: string | null;
      }>('SELECT id, status, archived_at FROM job_openings WHERE id = $1', [data.jobOpeningId]);

      if (openingRes.rows.length === 0) {
        res.status(404).json({ error: 'Job opening not found.' });
        return;
      }
      if (openingRes.rows[0].archived_at !== null) {
        res.status(422).json({ error: 'Cannot add an application to an archived job opening.' });
        return;
      }
      if (openingRes.rows[0].status === 'closed') {
        res.status(422).json({ error: 'Cannot add an application to a closed job opening.' });
        return;
      }

      const created = await db.transaction(async (tx) => {
        const appRes = await tx.query<AppRow>(
          `INSERT INTO applications (
            job_opening_id, candidate_name, candidate_email, source, notes, stage, interview_scheduled_at
          )
          VALUES ($1, $2, $3, $4, $5, 'Applied', $6)
          RETURNING *`,
          [
            data.jobOpeningId,
            data.candidateName,
            data.candidateEmail.toLowerCase(),
            data.source,
            data.notes,
            data.interviewScheduledAt ?? null,
          ]
        );
        const app = appRes.rows[0];
        await tx.query(
          `INSERT INTO application_events (application_id, event_type, actor_id, to_stage)
           VALUES ($1, 'created', $2, 'Applied')`,
          [app.id, req.user!.id]
        );
        return app;
      });

      res.status(201).json({ application: created });
    } catch (err) {
      next(err);
    }
  });

  // Single application detail + immutable timeline (Goal 3 & Goal 9)
  router.get('/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid application ID' });
        return;
      }

      const appRes = await db.query(
        `SELECT
          a.*,
          jo.title AS job_opening_title,
          jo.department AS job_opening_department,
          jo.status AS job_opening_status,
          jo.archived_at AS job_opening_archived_at,
          ROUND((EXTRACT(EPOCH FROM (NOW() - a.stage_entered_at)) / 86400.0)::numeric, 1)::float AS days_in_stage,
          (
            a.stage IN ('Applied', 'Screening', 'Interview', 'Offer')
            AND jo.archived_at IS NULL
            AND a.stage_entered_at < NOW() - INTERVAL '${STALLED_THRESHOLD_DAYS} days'
            AND NOT EXISTS (
              SELECT 1 FROM alert_dismissals ad
              WHERE ad.application_id = a.id AND ad.stage_version = a.stage_version
            )
          ) AS has_active_alert
         FROM applications a
         JOIN job_openings jo ON jo.id = a.job_opening_id
         WHERE a.id = $1`,
        [id]
      );

      if (appRes.rows.length === 0) {
        res.status(404).json({ error: 'Application not found' });
        return;
      }

      const user = req.user!;
      if (user.role === 'interviewer') {
        const assigned = await db.query(
          'SELECT 1 FROM application_interviewers WHERE application_id = $1 AND user_id = $2',
          [id, user.id]
        );
        if (assigned.rows.length === 0) {
          res.status(403).json({
            error: 'Forbidden: you are only permitted to view applications assigned to your interview panel.',
          });
          return;
        }
      }

      const interviewersRes = await db.query(
        `SELECT u.id, u.name, u.email, ai.assigned_at
         FROM application_interviewers ai
         JOIN users u ON u.id = ai.user_id
         WHERE ai.application_id = $1
         ORDER BY u.name ASC`,
        [id]
      );

      const timelineRes = await db.query(
        `SELECT
          ae.id,
          ae.application_id,
          ae.event_type,
          ae.actor_id,
          u.name AS actor_name,
          u.role AS actor_role,
          ae.from_stage,
          ae.to_stage,
          ae.rating,
          ae.recommendation,
          ae.comment,
          ae.metadata,
          ae.created_at
         FROM application_events ae
         JOIN users u ON u.id = ae.actor_id
         WHERE ae.application_id = $1
         ORDER BY ae.created_at ASC, ae.id ASC`,
        [id]
      );

      res.json({
        application: appRes.rows[0],
        interviewers: interviewersRes.rows,
        timeline: timelineRes.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  // Edit application fields (Goal 3)
  router.patch('/:id', requireRole('recruiter'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid application ID' });
        return;
      }

      if ('stage' in req.body) {
        res.status(400).json({
          error: 'Use the stage transition endpoints (/stage, /advance, /reject, /reinstate) to change pipeline stage.',
        });
        return;
      }

      const parsed = updateApplicationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
        return;
      }

      const existing = await db.query<AppRow>('SELECT * FROM applications WHERE id = $1', [id]);
      if (existing.rows.length === 0) {
        res.status(404).json({ error: 'Application not found' });
        return;
      }

      const curr = existing.rows[0];
      const u = parsed.data;
      const result = await db.query(
        `UPDATE applications
         SET candidate_name = $1,
             candidate_email = $2,
             source = $3,
             notes = $4,
             interview_scheduled_at = $5,
             updated_at = NOW()
         WHERE id = $6
         RETURNING *`,
        [
          u.candidateName ?? curr.candidate_name,
          u.candidateEmail ? u.candidateEmail.toLowerCase() : curr.candidate_email,
          u.source ?? curr.source,
          u.notes ?? curr.notes,
          u.interviewScheduledAt !== undefined ? u.interviewScheduledAt : curr.interview_scheduled_at,
          id,
        ]
      );

      res.json({ application: result.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  // Advance stage with strict validation (Goal 4)
  async function handleAdvance(
    appId: number,
    actorId: number,
    body: unknown
  ): Promise<AppRow> {
    const parsed = stageMoveSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new PipelineRuleError(parsed.error.issues[0]?.message ?? 'Invalid input', 400);
    }

    return db.transaction(async (tx) => {
      const existing = await tx.query<AppRow>('SELECT * FROM applications WHERE id = $1', [appId]);
      if (existing.rows.length === 0) {
        throw new PipelineRuleError('Application not found', 404);
      }

      const app = existing.rows[0];
      const nextStage = validateAdvance(app.stage, parsed.data.targetStage);

      const scheduledAt =
        parsed.data.interviewScheduledAt !== undefined
          ? parsed.data.interviewScheduledAt
          : app.interview_scheduled_at;

      const updated = await tx.query<AppRow>(
        `UPDATE applications
         SET stage = $1,
             stage_version = stage_version + 1,
             stage_entered_at = NOW(),
             interview_scheduled_at = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [nextStage, scheduledAt, appId]
      );

      await tx.query(
        `INSERT INTO application_events (application_id, event_type, actor_id, from_stage, to_stage)
         VALUES ($1, 'stage_changed', $2, $3, $4)`,
        [appId, actorId, app.stage, nextStage]
      );

      return updated.rows[0];
    });
  }

  router.patch('/:id/stage', requireRole('recruiter'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid application ID' });
        return;
      }
      const application = await handleAdvance(id, req.user!.id, req.body);
      res.json({ application });
    } catch (err) {
      if (err instanceof PipelineRuleError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.post('/:id/advance', requireRole('recruiter'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid application ID' });
        return;
      }
      const application = await handleAdvance(id, req.user!.id, req.body);
      res.json({ application });
    } catch (err) {
      if (err instanceof PipelineRuleError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Reject from any active stage (Goal 4)
  router.post('/:id/reject', requireRole('recruiter'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid application ID' });
        return;
      }
      const parsed = reasonSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid rejection payload' });
        return;
      }

      const application = await db.transaction(async (tx) => {
        const existing = await tx.query<AppRow>('SELECT * FROM applications WHERE id = $1', [id]);
        if (existing.rows.length === 0) {
          throw new PipelineRuleError('Application not found', 404);
        }

        const app = existing.rows[0];
        const priorStage = validateReject(app.stage);

        const updated = await tx.query<AppRow>(
          `UPDATE applications
           SET stage = 'Rejected',
               rejected_from_stage = $1,
               stage_version = stage_version + 1,
               stage_entered_at = NOW(),
               interview_scheduled_at = NULL,
               updated_at = NOW()
           WHERE id = $2
           RETURNING *`,
          [priorStage, id]
        );

        await tx.query(
          `INSERT INTO application_events (application_id, event_type, actor_id, from_stage, to_stage, comment)
           VALUES ($1, 'rejected', $2, $3, 'Rejected', $4)`,
          [id, req.user!.id, priorStage, parsed.data.reason ?? null]
        );

        return updated.rows[0];
      });

      res.json({ application });
    } catch (err) {
      if (err instanceof PipelineRuleError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Reinstate back to exact stage rejected from (Goal 4)
  router.post('/:id/reinstate', requireRole('recruiter'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid application ID' });
        return;
      }
      const parsed = reasonSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid reinstatement payload' });
        return;
      }

      const application = await db.transaction(async (tx) => {
        const existing = await tx.query<AppRow>('SELECT * FROM applications WHERE id = $1', [id]);
        if (existing.rows.length === 0) {
          throw new PipelineRuleError('Application not found', 404);
        }

        const app = existing.rows[0];
        const restoredStage = validateReinstate(app.stage, app.rejected_from_stage);

        const updated = await tx.query<AppRow>(
          `UPDATE applications
           SET stage = $1,
               rejected_from_stage = NULL,
               stage_version = stage_version + 1,
               stage_entered_at = NOW(),
               updated_at = NOW()
           WHERE id = $2
           RETURNING *`,
          [restoredStage, id]
        );

        await tx.query(
          `INSERT INTO application_events (application_id, event_type, actor_id, from_stage, to_stage, comment)
           VALUES ($1, 'reinstated', $2, 'Rejected', $3, $4)`,
          [id, req.user!.id, restoredStage, parsed.data.reason ?? null]
        );

        return updated.rows[0];
      });

      res.json({ application });
    } catch (err) {
      if (err instanceof PipelineRuleError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Assign interview panel (Goal 5)
  router.put('/:id/interviewers', requireRole('recruiter'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid application ID' });
        return;
      }

      const parsed = assignInterviewersSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'interviewerIds must be an array of user IDs.' });
        return;
      }

      const targetIds = Array.from(new Set(parsed.data.interviewerIds));

      const result = await db.transaction(async (tx) => {
        const appRes = await tx.query('SELECT id FROM applications WHERE id = $1', [id]);
        if (appRes.rows.length === 0) {
          throw new PipelineRuleError('Application not found', 404);
        }

        if (targetIds.length > 0) {
          const usersRes = await tx.query<{ id: number; name: string; role: string }>(
            'SELECT id, name, role FROM users WHERE id = ANY($1::int[])',
            [targetIds]
          );
          if (usersRes.rows.length !== targetIds.length) {
            throw new PipelineRuleError('One or more selected users do not exist.', 400);
          }
          const nonInterviewers = usersRes.rows.filter((u) => u.role !== 'interviewer');
          if (nonInterviewers.length > 0) {
            throw new PipelineRuleError(
              `Only users with the interviewer role may be assigned (${nonInterviewers
                .map((u) => u.name)
                .join(', ')} is a recruiter).`,
              422
            );
          }
        }

        const currentRes = await tx.query<{ user_id: number; name: string }>(
          `SELECT ai.user_id, u.name
           FROM application_interviewers ai
           JOIN users u ON u.id = ai.user_id
           WHERE ai.application_id = $1`,
          [id]
        );
        const currentIds = new Set(currentRes.rows.map((r) => r.user_id));
        const targetSet = new Set(targetIds);

        const toAdd = targetIds.filter((uid) => !currentIds.has(uid));
        const toRemove = currentRes.rows.filter((r) => !targetSet.has(r.user_id));

        for (const uid of toAdd) {
          await tx.query(
            `INSERT INTO application_interviewers (application_id, user_id, assigned_by)
             VALUES ($1, $2, $3)`,
            [id, uid, req.user!.id]
          );
          const uRes = await tx.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [uid]);
          await tx.query(
            `INSERT INTO application_events (application_id, event_type, actor_id, comment)
             VALUES ($1, 'interviewer_assigned', $2, $3)`,
            [id, req.user!.id, `Assigned ${uRes.rows[0]?.name ?? 'interviewer'} to panel`]
          );
        }

        for (const rem of toRemove) {
          await tx.query(
            'DELETE FROM application_interviewers WHERE application_id = $1 AND user_id = $2',
            [id, rem.user_id]
          );
          await tx.query(
            `INSERT INTO application_events (application_id, event_type, actor_id, comment)
             VALUES ($1, 'interviewer_unassigned', $2, $3)`,
            [id, req.user!.id, `Removed ${rem.name} from panel`]
          );
        }

        if (toAdd.length > 0 || toRemove.length > 0) {
          await tx.query('UPDATE applications SET updated_at = NOW() WHERE id = $1', [id]);
        }

        const finalPanel = await tx.query(
          `SELECT u.id, u.name, u.email, ai.assigned_at
           FROM application_interviewers ai
           JOIN users u ON u.id = ai.user_id
           WHERE ai.application_id = $1
           ORDER BY u.name ASC`,
          [id]
        );
        return finalPanel.rows;
      });

      res.json({ interviewers: result });
    } catch (err) {
      if (err instanceof PipelineRuleError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // Add immutable feedback to timeline (Goal 1, 5, 9)
  router.post('/:id/feedback', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid application ID' });
        return;
      }

      const parsed = feedbackSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid feedback input' });
        return;
      }

      const appRes = await db.query('SELECT id FROM applications WHERE id = $1', [id]);
      if (appRes.rows.length === 0) {
        res.status(404).json({ error: 'Application not found' });
        return;
      }

      const user = req.user!;
      if (user.role === 'interviewer') {
        const assigned = await db.query(
          'SELECT 1 FROM application_interviewers WHERE application_id = $1 AND user_id = $2',
          [id, user.id]
        );
        if (assigned.rows.length === 0) {
          res.status(403).json({
            error: 'Forbidden: you can only submit feedback for applications assigned to you.',
          });
          return;
        }
      }

      const event = await db.transaction(async (tx) => {
        const inserted = await tx.query(
          `INSERT INTO application_events (
            application_id, event_type, actor_id, rating, recommendation, comment
          )
          VALUES ($1, 'feedback_added', $2, $3, $4, $5)
          RETURNING *`,
          [
            id,
            user.id,
            parsed.data.rating ?? null,
            parsed.data.recommendation ?? null,
            parsed.data.comment,
          ]
        );

        await tx.query('UPDATE applications SET updated_at = NOW() WHERE id = $1', [id]);
        return inserted.rows[0];
      });

      res.status(201).json({ event });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
