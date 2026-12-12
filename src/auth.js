import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { pool } from './db.js';
import { config } from './config.js';

export async function seedAdmin() {
  const email = config.ADMIN_EMAIL.toLowerCase();
  const existing = await pool.query('SELECT id FROM users WHERE email=$1', [email]);
  if (existing.rowCount) return;
  const hash = await bcrypt.hash(config.ADMIN_PASSWORD, 12);
  await pool.query(
    `INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,'admin')`,
    [config.ADMIN_NAME, email, hash]
  );
  console.log(`Initial administrator created: ${email}`);
}

export function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: 'تسجيل الدخول مطلوب' });
  next();
}
export function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.status(403).json({ error: 'غير مسموح' });
  }
  next();
}
export function issueCsrf(req) {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  return req.session.csrfToken;
}
export function requireCsrf(req, res, next) {
  const sent = req.get('x-csrf-token');
  const expected = req.session?.csrfToken;
  if (!sent || !expected || sent !== expected) {
    return res.status(403).json({ error: 'طلب غير صالح. حدّث الصفحة وحاول مرة أخرى.' });
  }
  next();
}
export async function loginUser(email, password) {
  const result = await pool.query(
    'SELECT id,name,email,password_hash,role FROM users WHERE email=$1',
    [email.toLowerCase()]
  );
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return null;
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}
