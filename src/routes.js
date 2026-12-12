import express from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool, withTransaction } from './db.js';
import { requireAuth, requireAdmin, requireCsrf, issueCsrf, loginUser } from './auth.js';
import { config } from './config.js';
import { buildFawryCharge, createFawryCharge, verifyFawryNotification, fawryConfigured } from './fawry.js';
import { newMerchantReference, money } from './security.js';

export const router = express.Router();

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(100)
});
const orderSchema = z.object({
  items: z.array(z.object({
    productId: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().min(1).max(10)
  })).min(1).max(20),
  customerMobile: z.string().regex(/^01[0125][0-9]{8}$/),
  playerId: z.string().trim().min(1).max(200)
});
const productSchema = z.object({
  slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(160),
  description: z.string().max(2000).default(''),
  imageUrl: z.string().url().max(1000).or(z.literal('')).default(''),
  category: z.string().trim().min(2).max(80).default('games'),
  pricePiasters: z.number().int().min(0).max(100000000),
  active: z.boolean().default(true)
});

router.get('/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true, database: 'connected', paymentProvider: fawryConfigured() ? 'configured' : 'not_configured' });
});

router.get('/csrf', (req, res) => {
  res.json({ csrfToken: issueCsrf(req) });
});

router.post('/auth/register', requireCsrf, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'بيانات التسجيل غير صحيحة' });
  const { name, email, password } = parsed.data;
  const hash = await bcrypt.hash(password, 12);
  try {
    const result = await pool.query(
      `INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3)
       RETURNING id,name,email,role`,
      [name, email.toLowerCase(), hash]
    );
    await new Promise((resolve, reject) =>
      req.session.regenerate(err => err ? reject(err) : resolve())
    );
    req.session.user = result.rows[0];
    const csrfToken = issueCsrf(req);
    res.status(201).json({ user: req.session.user, csrfToken });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'البريد الإلكتروني مسجل بالفعل' });
    throw error;
  }
});

router.post('/auth/login', requireCsrf, async (req, res) => {
  const email = String(req.body?.email ?? '').trim();
  const password = String(req.body?.password ?? '');
  if (!z.string().email().safeParse(email).success || password.length > 100) {
    return res.status(400).json({ error: 'بيانات الدخول غير صحيحة' });
  }
  const user = await loginUser(email, password);
  if (!user) return res.status(401).json({ error: 'البريد أو كلمة المرور غير صحيحة' });
  await new Promise((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
  req.session.user = user;
  issueCsrf(req);
  res.json({ user, csrfToken: req.session.csrfToken });
});

router.post('/auth/logout', requireAuth, requireCsrf, async (req, res) => {
  await new Promise((resolve, reject) => req.session.destroy(err => err ? reject(err) : resolve()));
  res.clearCookie('game_store.sid');
  res.json({ ok: true });
});

router.get('/auth/me', (req, res) => res.json({ user: req.session.user ?? null }));

router.get('/products', async (req, res) => {
  const result = await pool.query(
    `SELECT id,slug,name,description,image_url AS "imageUrl",category,
            price_piasters AS "pricePiasters",currency
     FROM products WHERE active=true ORDER BY id DESC`
  );
  res.json({ products: result.rows });
});

router.post('/orders', requireAuth, requireCsrf, async (req, res) => {
  const parsed = orderSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'بيانات الطلب غير صحيحة' });
  const { items, customerMobile, playerId } = parsed.data;
  const customerName = req.session.user.name;
  const customerEmail = req.session.user.email;
  const order = await withTransaction(async client => {
    const ids = [...new Set(items.map(x => x.productId))];
    const products = await client.query(
      'SELECT id,name,price_piasters FROM products WHERE active=true AND id=ANY($1::bigint[]) FOR SHARE',
      [ids]
    );
    if (products.rowCount !== ids.length) throw Object.assign(new Error('منتج غير متاح'), { status: 400 });
    const byId = new Map(products.rows.map(p => [String(p.id), p]));
    let total = 0;
    const lines = items.map(item => {
      const p = byId.get(String(item.productId));
      const line = Number(p.price_piasters) * item.quantity;
      total += line;
      return { productId: p.id, name: p.name, quantity: item.quantity, unit: Number(p.price_piasters), line };
    });
    if (!Number.isSafeInteger(total) || total <= 0) throw Object.assign(new Error('قيمة الطلب غير صالحة'), { status: 400 });
    const inserted = await client.query(
      `INSERT INTO orders(user_id,total_piasters,customer_name,customer_mobile,customer_email,player_id)
       VALUES($1,$2,$3,$4,$5,$6)
       RETURNING id,public_id,status,payment_status,total_piasters,created_at,player_id`,
      [req.session.user.id, total, customerName, customerMobile, customerEmail, playerId]
    );
    const row = inserted.rows[0];
    for (const line of lines) {
      await client.query(
        `INSERT INTO order_items(order_id,product_id,product_name,quantity,unit_price_piasters,line_total_piasters)
         VALUES($1,$2,$3,$4,$5,$6)`,
        [row.id, line.productId, line.name, line.quantity, line.unit, line.line]
      );
    }
    return row;
  });
  res.status(201).json({
    order: {
      id: order.public_id, status: order.status, paymentStatus: order.payment_status,
      playerId: order.player_id,
      total: money(order.total_piasters), currency: 'EGP'
    }
  });
});

router.get('/orders', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT public_id AS id,status,payment_status AS "paymentStatus",
            total_piasters AS "totalPiasters",player_id AS "playerId",
            created_at AS "createdAt"
     FROM orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,
    [req.session.user.id]
  );
  res.json({ orders: result.rows.map(o => ({ ...o, total: money(o.totalPiasters), currency: 'EGP' })) });
});

router.post('/orders/:publicId/pay/fawry', requireAuth, requireCsrf, async (req, res) => {
  if (!fawryConfigured()) return res.status(503).json({ error: 'الدفع غير مفعّل حتى يتم إعداد حساب التاجر المعتمد' });

  // Lock the order while creating its provider charge. This prevents two
  // simultaneous requests from creating two Fawry charges for one order.
  const payment = await withTransaction(async client => {
    const orderResult = await client.query(
      `SELECT o.* FROM orders o
       WHERE o.public_id=$1 AND o.user_id=$2
       FOR UPDATE`,
      [req.params.publicId, req.session.user.id]
    );
    const order = orderResult.rows[0];
    if (!order) throw Object.assign(new Error('الطلب غير موجود'), { status: 404 });
    if (order.payment_status === 'paid') {
      throw Object.assign(new Error('الطلب مدفوع بالفعل'), { status: 409 });
    }
    if (order.payment_status === 'pending') {
      throw Object.assign(new Error('يوجد طلب دفع قائم بالفعل'), { status: 409 });
    }

    const lines = await client.query(
      'SELECT product_name,quantity FROM order_items WHERE order_id=$1 ORDER BY id',
      [order.id]
    );
    const merchantRefNum = newMerchantReference();
    const itemName = lines.rows.map(x => x.product_name).join(', ').slice(0, 100);
    const payload = buildFawryCharge({
      merchantRefNum,
      amountPiasters: Number(order.total_piasters),
      customerName: String(order.customer_name).slice(0, 100),
      customerMobile: order.customer_mobile,
      customerEmail: order.customer_email,
      itemName
    });

    // The provider request is bounded by AbortSignal.timeout(15000).
    const provider = await createFawryCharge(payload);
    const providerRef = provider.referenceNumber ?? provider.fawryRefNumber ?? null;
    await client.query(
      `INSERT INTO payments(order_id,provider,merchant_ref_num,provider_ref_num,status,amount_piasters,provider_payload)
       VALUES($1,'fawry',$2,$3,'pending',$4,$5)`,
      [order.id, merchantRefNum, providerRef, order.total_piasters,
       JSON.stringify({ statusCode: provider.statusCode, statusDescription: provider.statusDescription })]
    );
    await client.query(
      `UPDATE orders SET payment_status='pending',updated_at=NOW() WHERE id=$1`,
      [order.id]
    );

    return {
      merchantRefNum,
      providerRef,
      totalPiasters: order.total_piasters,
      provider
    };
  });

  res.status(201).json({
    payment: {
      provider: 'fawry', status: 'pending', merchantReference: payment.merchantRefNum,
      referenceNumber: payment.providerRef, amount: money(payment.totalPiasters),
      paymentMethod: config.FAWRY_PAYMENT_METHOD,
      paymentUrl: payment.provider.paymentDeepLink ?? null,
      qrCode: payment.provider.paymentQr ?? payment.provider.qrCode ?? null,
      expiresAt: payment.provider.expirationTime ?? null
    }
  });
});

router.post('/webhooks/fawry/v2', async (req, res) => {
  if (!verifyFawryNotification(req.body)) return res.status(401).send('Invalid signature');
  const body = req.body;
  const result = await withTransaction(async client => {
    const paymentResult = await client.query(
      `SELECT p.*,o.id AS internal_order_id,o.total_piasters
       FROM payments p JOIN orders o ON o.id=p.order_id
       WHERE p.merchant_ref_num=$1 FOR UPDATE OF p,o`,
      [String(body.merchantRefNumber)]
    );
    const payment = paymentResult.rows[0];
    if (!payment) return { missing: true };
    const receivedOrderAmount = Math.round(Number(body.orderAmount) * 100);
    if (receivedOrderAmount !== Number(payment.total_piasters)) return { mismatch: true };
    const status = String(body.orderStatus).toUpperCase();
    if (status === 'PAID' && payment.status !== 'paid') {
      await client.query(
        `UPDATE payments SET status='paid',provider_ref_num=COALESCE($2,provider_ref_num),
         provider_payload=$3,updated_at=NOW() WHERE id=$1`,
        [payment.id, String(body.fawryRefNumber ?? body.referenceNumber ?? ''), JSON.stringify({ orderStatus: status, paymentMethod: body.paymentMethod })]
      );
      await client.query(
        `UPDATE orders SET payment_status='paid',status='paid',updated_at=NOW() WHERE id=$1`,
        [payment.internal_order_id]
      );
    } else if (['EXPIRED','CANCELED','FAILED'].includes(status) && payment.status !== 'paid') {
      await client.query(
        `UPDATE payments SET status=$2,provider_payload=$3,updated_at=NOW() WHERE id=$1`,
        [payment.id, status === 'EXPIRED' ? 'expired' : 'failed', JSON.stringify({ orderStatus: status })]
      );
      await client.query(
        `UPDATE orders SET payment_status='failed',updated_at=NOW() WHERE id=$1 AND payment_status<>'paid'`,
        [payment.internal_order_id]
      );
    }
    return { ok: true };
  });
  if (result.missing) return res.status(404).send('Unknown payment');
  if (result.mismatch) return res.status(409).send('Amount mismatch');
  res.status(200).send('OK');
});

router.get('/admin/summary', requireAuth, requireAdmin, async (_req, res) => {
  const [orders, users, products, revenue] = await Promise.all([
    pool.query('SELECT COUNT(*)::int AS count FROM orders'),
    pool.query('SELECT COUNT(*)::int AS count FROM users'),
    pool.query('SELECT COUNT(*)::int AS count FROM products'),
    pool.query(`SELECT COALESCE(SUM(total_piasters),0)::bigint AS total FROM orders WHERE payment_status='paid'`)
  ]);
  res.json({
    orders: orders.rows[0].count, users: users.rows[0].count,
    products: products.rows[0].count, revenueEgp: money(revenue.rows[0].total)
  });
});

router.post('/admin/products', requireAuth, requireAdmin, requireCsrf, async (req, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'بيانات المنتج غير صحيحة' });
  const p = parsed.data;
  const result = await pool.query(
    `INSERT INTO products(slug,name,description,image_url,category,price_piasters,active)
     VALUES($1,$2,$3,$4,$5,$6,$7)
     RETURNING id,slug,name,price_piasters AS "pricePiasters"`,
    [p.slug,p.name,p.description,p.imageUrl,p.category,p.pricePiasters,p.active]
  );
  res.status(201).json({ product: result.rows[0] });
});

router.patch('/admin/products/:id', requireAuth, requireAdmin, requireCsrf, async (req, res) => {
  const parsed = productSchema.partial().safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data).length === 0) return res.status(400).json({ error: 'بيانات المنتج غير صحيحة' });
  const fields = {
    slug: 'slug', name: 'name', description: 'description', imageUrl: 'image_url',
    category: 'category', pricePiasters: 'price_piasters', active: 'active'
  };
  const values = [];
  const sets = [];
  for (const [key, value] of Object.entries(parsed.data)) {
    values.push(value);
    sets.push(`${fields[key]}=$${values.length}`);
  }
  values.push(req.params.id);
  const result = await pool.query(
    `UPDATE products SET ${sets.join(',')},updated_at=NOW() WHERE id=$${values.length}
     RETURNING id,slug,name,price_piasters AS "pricePiasters",active`,
    values
  );
  if (!result.rowCount) return res.status(404).json({ error: 'المنتج غير موجود' });
  res.json({ product: result.rows[0] });
});

router.get('/admin/orders', requireAuth, requireAdmin, async (_req, res) => {
  const result = await pool.query(
    `SELECT o.public_id AS id,o.status,o.payment_status AS "paymentStatus",
     o.total_piasters AS "totalPiasters",o.customer_name AS "customerName",
     o.customer_mobile AS "customerMobile",o.player_id AS "playerId",
     o.created_at AS "createdAt",u.email
     FROM orders o JOIN users u ON u.id=o.user_id
     ORDER BY o.created_at DESC LIMIT 200`
  );
  res.json({ orders: result.rows.map(o => ({ ...o, total: money(o.totalPiasters), currency: 'EGP' })) });
});

router.patch('/admin/orders/:publicId/status', requireAuth, requireAdmin, requireCsrf, async (req, res) => {
  const status = z.enum(['processing','completed','cancelled']).safeParse(req.body?.status);
  if (!status.success) return res.status(400).json({ error: 'حالة غير صحيحة' });
  const result = await pool.query(
    `UPDATE orders SET status=$1,updated_at=NOW()
     WHERE public_id=$2 AND (payment_status='paid' OR $1='cancelled')
     RETURNING public_id AS id,status,payment_status AS "paymentStatus"`,
    [status.data, req.params.publicId]
  );
  if (!result.rowCount) return res.status(409).json({ error: 'لا يمكن تغيير حالة الطلب قبل تأكيد الدفع أو أن الطلب غير موجود' });
  res.json({ order: result.rows[0] });
});


// Central catalog API for the original games/packages UI.
const catalogSchema = z.array(z.object({
  id: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(160),
  currency: z.string().trim().min(1).max(30),
  inputLabel: z.string().trim().min(1).max(120),
  inputPlaceholder: z.string().max(200).optional().default(''),
  image: z.string().max(1000).optional().default(''),
  badge: z.string().max(80).optional().default(''),
  packages: z.array(z.object({
    id: z.string().trim().min(1).max(120),
    amount: z.string().trim().min(1).max(100),
    price: z.number().finite().positive().max(1000000)
  })).max(500)
})).max(200);

router.get('/catalog', async (_req, res) => {
  const result = await pool.query('SELECT catalog FROM storefront_catalog WHERE id=1');
  res.json({ catalog: result.rows[0]?.catalog ?? null });
});

router.put('/admin/catalog', requireAuth, requireAdmin, requireCsrf, async (req, res) => {
  const parsed = catalogSchema.safeParse(req.body?.catalog);
  if (!parsed.success) return res.status(400).json({ error: 'بيانات الكتالوج غير صحيحة' });

  try {
    const catalog = await withTransaction(async client => {
      // Serialize catalog writes across concurrent admin requests.
      await client.query('SELECT pg_advisory_xact_lock(20261212, 1)');

      const activeSlugs = [];
      const seenSlugs = new Set();

      for (const game of parsed.data) {
        for (const pkg of game.packages) {
          const rawSlug = `topup-${game.id}-${pkg.id}`
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '');

          const slug = rawSlug.slice(0, 120);
          if (slug.length < 2) {
            throw Object.assign(new Error('معرف باقة غير صالح'), { status: 400 });
          }

          if (seenSlugs.has(slug)) {
            throw Object.assign(
              new Error('يوجد أكثر من منتج له نفس المعرف بعد معالجة البيانات'),
              { status: 400 }
            );
          }
          seenSlugs.add(slug);

          const pricePiasters = Math.round(pkg.price * 100);
          if (!Number.isSafeInteger(pricePiasters) ||
              pricePiasters < 1 || pricePiasters > 100000000) {
            throw Object.assign(new Error('سعر الباقة خارج الحدود المسموحة'), { status: 400 });
          }

          const result = await client.query(
            `INSERT INTO products
              (slug,name,description,category,price_piasters,currency,active)
             VALUES($1,$2,$3,'game-topup',$4,'EGP',true)
             ON CONFLICT(slug) DO UPDATE SET
               name=EXCLUDED.name,
               description=EXCLUDED.description,
               category='game-topup',
               price_piasters=EXCLUDED.price_piasters,
               currency='EGP',
               active=true,
               updated_at=NOW()
             RETURNING id`,
            [
              slug,
              `${game.name} - ${pkg.amount}`,
              `شحن ${game.name}: ${pkg.amount}`,
              pricePiasters
            ]
          );

          pkg.productId = String(result.rows[0].id);
          activeSlugs.push(slug);
        }
      }

      if (activeSlugs.length) {
        await client.query(
          `UPDATE products SET active=false,updated_at=NOW()
           WHERE category='game-topup' AND NOT (slug=ANY($1::varchar[]))`,
          [activeSlugs]
        );
      } else {
        await client.query(
          `UPDATE products SET active=false,updated_at=NOW()
           WHERE category='game-topup'`
        );
      }

      const saved = await client.query(
        `INSERT INTO storefront_catalog(id,catalog,updated_at)
         VALUES(1,$1,NOW())
         ON CONFLICT(id) DO UPDATE
         SET catalog=EXCLUDED.catalog,updated_at=NOW()
         RETURNING catalog`,
        [JSON.stringify(parsed.data)]
      );

      return saved.rows[0].catalog;
    });

    res.json({ catalog, saved: true });
  } catch (error) {
    if (error.status === 400) {
      return res.status(400).json({ error: error.message });
    }
    throw error;
  }
});
