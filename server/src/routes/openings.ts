import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseClient } from '../db/client.js';
import { requireAuth, requireRole } from '../auth/middleware.js';

const createOpeningSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters'),
  department: z.string().trim().min(2, 'Department is required'),
  description: z.string().trim().default(''),
  status: z.enum(['open', 'closed']).default('open'),
});

const updateOpeningSchema = z.object({
  title: z.string().trim().min(2).optional(),
  department: z.string().trim().min(2).optional(),
  description: z.string().trim().optional(),
  status: z.enum(['open', 'closed']).optional(),
});

export function createOpeningsRouter(db: DatabaseClient): Router {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/', async (req, res, next) => {
    try {
      const includeArchived = req.query.includeArchived === 'true';
      const status = req.query.status;
      const user = req.user!;

      const conditions: string[] = [];
      const params: unknown[] = [];
      let idx = 1;

      if (!includeArchived) {
        conditions.push('jo.archived_at IS NULL');
      }
      if (status === 'open' || status === 'closed') {
        conditions.push(`jo.status = $${idx++}`);
        params.push(status);
      }

      if (user.role === 'interviewer') {
        conditions.push(
          `EXISTS (
            SELECT 1 FROM applications a
            JOIN application_interviewers ai ON ai.application_id = a.id
            WHERE a.job_opening_id = jo.id AND ai.user_id = $${idx++}
          )`
        );
        params.push(user.id);
      }

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const appScopeJoin =
        user.role === 'interviewer'
          ? `JOIN application_interviewers ai_scope ON ai_scope.application_id = a.id AND ai_scope.user_id = $${idx++}`
          : '';
      if (user.role === 'interviewer') {
        params.push(user.id);
      }

      const querySql = `
        SELECT
          jo.id,
          jo.title,
          jo.department,
          jo.description,
          jo.status,
          jo.archived_at,
          jo.created_by,
          jo.created_at,
          jo.updated_at,
          COUNT(a.id)::int AS total_applications,
          COUNT(a.id) FILTER (WHERE a.stage IN ('Applied', 'Screening', 'Interview', 'Offer'))::int AS active_applications,
          COUNT(a.id) FILTER (WHERE a.stage = 'Applied')::int AS applied_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Screening')::int AS screening_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Interview')::int AS interview_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Offer')::int AS offer_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Hired')::int AS hired_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Rejected')::int AS rejected_count
        FROM job_openings jo
        LEFT JOIN applications a ON a.job_opening_id = jo.id
          ${user.role === 'interviewer' ? 'AND EXISTS (SELECT 1 FROM application_interviewers ai2 WHERE ai2.application_id = a.id AND ai2.user_id = $' + (idx - 1) + ')' : ''}
        ${whereSql}
        GROUP BY jo.id
        ORDER BY (jo.archived_at IS NOT NULL) ASC, (jo.status = 'closed') ASC, jo.created_at DESC
      `;

      // Remove unused appScopeJoin param if not interpolated directly
      const finalParams = user.role === 'interviewer' ? params.slice(0, idx - 1) : params;
      if (user.role === 'interviewer') {
        // Re-push user.id because we referenced $(idx - 1) in LEFT JOIN
        // Actually simplify by referencing the same parameter index as EXISTS!
      }
      void appScopeJoin;
      void finalParams;

      // Clean deterministic parameter indexing:
      const cleanParams: unknown[] = [];
      const cleanConds: string[] = [];
      let p = 1;

      if (!includeArchived) {
        cleanConds.push('jo.archived_at IS NULL');
      }
      if (status === 'open' || status === 'closed') {
        cleanConds.push(`jo.status = $${p++}`);
        cleanParams.push(status);
      }

      let interviewerParamIndex: number | null = null;
      if (user.role === 'interviewer') {
        interviewerParamIndex = p++;
        cleanParams.push(user.id);
        cleanConds.push(
          `EXISTS (
            SELECT 1 FROM applications a_ex
            JOIN application_interviewers ai_ex ON ai_ex.application_id = a_ex.id
            WHERE a_ex.job_opening_id = jo.id AND ai_ex.user_id = $${interviewerParamIndex}
          )`
        );
      }

      const cleanWhere = cleanConds.length > 0 ? `WHERE ${cleanConds.join(' AND ')}` : '';
      const joinFilter =
        interviewerParamIndex !== null
          ? `AND EXISTS (SELECT 1 FROM application_interviewers ai_f WHERE ai_f.application_id = a.id AND ai_f.user_id = $${interviewerParamIndex})`
          : '';

      const result = await db.query(
        `
        SELECT
          jo.id,
          jo.title,
          jo.department,
          jo.description,
          jo.status,
          jo.archived_at,
          jo.created_by,
          jo.created_at,
          jo.updated_at,
          COUNT(a.id)::int AS total_applications,
          COUNT(a.id) FILTER (WHERE a.stage IN ('Applied', 'Screening', 'Interview', 'Offer'))::int AS active_applications,
          COUNT(a.id) FILTER (WHERE a.stage = 'Applied')::int AS applied_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Screening')::int AS screening_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Interview')::int AS interview_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Offer')::int AS offer_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Hired')::int AS hired_count,
          COUNT(a.id) FILTER (WHERE a.stage = 'Rejected')::int AS rejected_count
        FROM job_openings jo
        LEFT JOIN applications a ON a.job_opening_id = jo.id ${joinFilter}
        ${cleanWhere}
        GROUP BY jo.id
        ORDER BY (jo.archived_at IS NOT NULL) ASC, (jo.status = 'closed') ASC, jo.created_at DESC
        `,
        cleanParams
      );
      void querySql;

      res.json({ openings: result.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requireRole('recruiter'), async (req, res, next) => {
    try {
      const parsed = createOpeningSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
        return;
      }

      const { title, department, description, status } = parsed.data;
      const result = await db.query(
        `INSERT INTO job_openings (title, department, description, status, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [title, department, description, status, req.user!.id]
      );

      res.status(201).json({ opening: result.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid opening ID' });
        return;
      }

      const openingRes = await db.query('SELECT * FROM job_openings WHERE id = $1', [id]);
      if (openingRes.rows.length === 0) {
        res.status(404).json({ error: 'Job opening not found' });
        return;
      }

      const user = req.user!;
      if (user.role === 'interviewer') {
        const accessRes = await db.query(
          `SELECT 1 FROM applications a
           JOIN application_interviewers ai ON ai.application_id = a.id
           WHERE a.job_opening_id = $1 AND ai.user_id = $2
           LIMIT 1`,
          [id, user.id]
        );
        if (accessRes.rows.length === 0) {
          res.status(403).json({
            error: 'Forbidden: you have no assigned applications in this job opening.',
          });
          return;
        }
      }

      const appParams: unknown[] = [id];
      const interviewerScope =
        user.role === 'interviewer'
          ? `AND EXISTS (SELECT 1 FROM application_interviewers ai_s WHERE ai_s.application_id = a.id AND ai_s.user_id = $2)`
          : '';
      if (user.role === 'interviewer') {
        appParams.push(user.id);
      }

      const appsRes = await db.query(
        `SELECT
          a.*,
          EXTRACT(EPOCH FROM (NOW() - a.stage_entered_at)) / 86400.0 AS days_in_stage,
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
         WHERE a.job_opening_id = $1 ${interviewerScope}
         ORDER BY a.updated_at DESC`,
        appParams
      );

      res.json({
        opening: openingRes.rows[0],
        applications: appsRes.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', requireRole('recruiter'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid opening ID' });
        return;
      }

      const parsed = updateOpeningSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
        return;
      }

      const existing = await db.query('SELECT * FROM job_openings WHERE id = $1', [id]);
      if (existing.rows.length === 0) {
        res.status(404).json({ error: 'Job opening not found' });
        return;
      }

      const current = existing.rows[0] as {
        title: string;
        department: string;
        description: string;
        status: string;
      };
      const updates = parsed.data;

      const result = await db.query(
        `UPDATE job_openings
         SET title = $1,
             department = $2,
             description = $3,
             status = $4,
             updated_at = NOW()
         WHERE id = $5
         RETURNING *`,
        [
          updates.title ?? current.title,
          updates.department ?? current.department,
          updates.description ?? current.description,
          updates.status ?? current.status,
          id,
        ]
      );

      res.json({ opening: result.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/archive', requireRole('recruiter'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid opening ID' });
        return;
      }

      const result = await db.query(
        `UPDATE job_openings
         SET archived_at = COALESCE(archived_at, NOW()),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id]
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Job opening not found' });
        return;
      }

      res.json({ opening: result.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/restore', requireRole('recruiter'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid opening ID' });
        return;
      }

      const result = await db.query(
        `UPDATE job_openings
         SET archived_at = NULL,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id]
      );

      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Job opening not found' });
        return;
      }

      res.json({ opening: result.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
