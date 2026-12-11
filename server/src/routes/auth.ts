import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { DatabaseClient } from '../db/client.js';
import { signAuthToken, type UserRole } from '../auth/jwt.js';
import { requireAuth, requireRole, SESSION_COOKIE_NAME } from '../auth/middleware.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export function createAuthRouter(db: DatabaseClient): Router {
  const router = Router();

  router.post('/login', async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid email and password are required.' });
        return;
      }

      const email = parsed.data.email.trim().toLowerCase();
      const userRes = await db.query<{
        id: number;
        name: string;
        email: string;
        password_hash: string;
        role: UserRole;
      }>('SELECT id, name, email, password_hash, role FROM users WHERE LOWER(email) = $1', [
        email,
      ]);

      if (userRes.rows.length === 0) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const row = userRes.rows[0];
      const matches = await bcrypt.compare(parsed.data.password, row.password_hash);
      if (!matches) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const user = {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
      };
      const token = signAuthToken(user);
      const isSecure = process.env.COOKIE_SECURE === 'true';

      res.cookie(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: isSecure ? 'none' : 'lax',
        secure: isSecure,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.json({ user, token });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', (_req, res) => {
    const isSecure = process.env.COOKIE_SECURE === 'true';
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: isSecure ? 'none' : 'lax',
      secure: isSecure,
    });
    res.json({ ok: true });
  });

  router.get('/me', requireAuth(db), (req, res) => {
    res.json({ user: req.user });
  });

  router.get('/users', requireAuth(db), requireRole('recruiter'), async (req, res, next) => {
    try {
      const roleFilter = req.query.role;
      const params: unknown[] = [];
      let whereClause = '';
      if (roleFilter === 'recruiter' || roleFilter === 'interviewer') {
        whereClause = 'WHERE role = $1';
        params.push(roleFilter);
      }
      const result = await db.query<{
        id: number;
        name: string;
        email: string;
        role: UserRole;
      }>(`SELECT id, name, email, role FROM users ${whereClause} ORDER BY name ASC`, params);
      res.json({ users: result.rows });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
