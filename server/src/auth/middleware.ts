import type { NextFunction, Request, Response } from 'express';
import type { DatabaseClient } from '../db/client.js';
import { verifyAuthToken, type AuthUser, type UserRole } from './jwt.js';

export const SESSION_COOKIE_NAME = 'hp_session';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  return null;
}

export function requireAuth(db: DatabaseClient) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token = extractToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    try {
      const decoded = verifyAuthToken(token);
      // Verify the user still exists and role matches DB truth
      const userRes = await db.query<{
        id: number;
        name: string;
        email: string;
        role: UserRole;
      }>('SELECT id, name, email, role FROM users WHERE id = $1', [decoded.id]);

      if (userRes.rows.length === 0) {
        res.status(401).json({ error: 'Session user no longer exists' });
        return;
      }

      req.user = userRes.rows[0];
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired session' });
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Forbidden: requires ${allowedRoles.join(' or ')} role`,
      });
      return;
    }
    next();
  };
}
