import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { Pool, type PoolClient } from 'pg';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbExecutor {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface DatabaseClient extends DbExecutor {
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
  dialect: 'postgres' | 'pglite';
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const candidateSchemaPaths = [
  path.resolve(__dirname, 'schema.sql'),
  path.resolve(__dirname, '..', '..', 'src', 'db', 'schema.sql'),
];
const schemaPath = candidateSchemaPaths.find((p) => fs.existsSync(p)) ?? candidateSchemaPaths[0];

export async function createDatabaseClient(options?: {
  databaseUrl?: string;
  pgliteDir?: string;
}): Promise<DatabaseClient> {
  const databaseUrl = options?.databaseUrl ?? process.env.DATABASE_URL;

  if (databaseUrl && databaseUrl.trim().length > 0) {
    const needsSsl =
      databaseUrl.includes('sslmode=require') ||
      databaseUrl.includes('supabase.co') ||
      databaseUrl.includes('neon.tech') ||
      databaseUrl.includes('render.com');

    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    });

    const wrapClient = (client: PoolClient): DbExecutor => ({
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const res = await client.query(sql, params);
        return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
      },
    });

    return {
      dialect: 'postgres',
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const res = await pool.query(sql, params);
        return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
      },
      async exec(sql: string) {
        await pool.query(sql);
      },
      async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await fn(wrapClient(client));
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
  }

  const defaultDataDir = path.resolve(__dirname, '..', '..', '..', 'data', 'pglite');
  const pgliteDir =
    options?.pgliteDir ??
    process.env.PGLITE_DIR ??
    defaultDataDir;

  if (pgliteDir !== 'memory://') {
    fs.mkdirSync(pgliteDir, { recursive: true });
  }

  const pg = new PGlite(pgliteDir === 'memory://' ? undefined : pgliteDir);
  await pg.waitReady;

  return {
    dialect: 'pglite',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
      const res = await pg.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql: string) {
      await pg.exec(sql);
    },
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) => {
        const executor: DbExecutor = {
          async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
            const res = await tx.query<R>(sql, params);
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          },
        };
        return fn(executor);
      });
    },
    async close() {
      await pg.close();
    },
  };
}

export async function runMigrations(db: DatabaseClient): Promise<void> {
  const sql = fs.readFileSync(schemaPath, 'utf-8');
  await db.exec(sql);
}
