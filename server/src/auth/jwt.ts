import jwt from 'jsonwebtoken';

export type UserRole = 'recruiter' | 'interviewer';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
}

const DEFAULT_DEV_SECRET = 'dev-hiring-pipeline-secret-change-in-production';

function getJwtSecret(): string {
  return process.env.JWT_SECRET || DEFAULT_DEV_SECRET;
}

export function signAuthToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: String(user.id),
      name: user.name,
      email: user.email,
      role: user.role,
    },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

export function verifyAuthToken(token: string): AuthUser {
  const payload = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload;
  const id = Number(payload.sub);
  if (!Number.isInteger(id) || (payload.role !== 'recruiter' && payload.role !== 'interviewer')) {
    throw new Error('Invalid token payload');
  }
  return {
    id,
    name: String(payload.name),
    email: String(payload.email),
    role: payload.role,
  };
}
