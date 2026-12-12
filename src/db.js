import pg from 'pg';
import fs from 'node:fs';
import { config } from './config.js';
const { Pool } = pg;

export const pool = new Pool({
  connectionString: config.DATABASE_URL,
  ssl: config.NODE_ENV === 'production'
    ? {
        ca: fs.readFileSync(new URL('../certs/railway-postgres-root.crt', import.meta.url), 'utf8'),
        rejectUnauthorized: true
      }
    : undefined,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const value = await fn(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
