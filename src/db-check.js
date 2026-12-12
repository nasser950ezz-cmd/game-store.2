import { pool } from './db.js';
try {
  const result = await pool.query('SELECT current_database() AS database, NOW() AS checked_at');
  console.log(result.rows[0]);
} finally {
  await pool.end();
}
