import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { processFawryWebhook } from '../src/fawry-webhook.js';

const { Client } = pg;

test('Fawry webhook PostgreSQL state transitions', {
  skip: process.env.RUN_PAYMENT_PG_INTEGRATION !== '1'
}, async t => {
  const host = process.env.PGHOST || '';
  const port = Number(process.env.PGPORT || 5432);
  const database = process.env.PGDATABASE || '';

  assert.ok(host.startsWith('/'), 'Only a local Unix socket is allowed');
  assert.equal(port, 55432, 'Unexpected test database port');
  assert.equal(database, 'nexus_store_test', 'Wrong test database');

  const client = new Client({
    host,
    port,
    database,
    user: process.env.PGUSER || undefined
  });

  await client.connect();

  const fixtures = [];

  const withTransaction = async fn => {
    await client.query('BEGIN');
    try {
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  };

  async function createFixture() {
    const suffix = randomUUID();
    const user = await client.query(
      `INSERT INTO users(name,email,password_hash)
       VALUES('Webhook Test',$1,'not-a-real-password-hash')
       RETURNING id`,
      [`webhook-${suffix}@example.test`]
    );

    const product = await client.query(
      `INSERT INTO products(slug,name,category,price_piasters)
       VALUES($1,'Webhook Test Product','test',10000)
       RETURNING id`,
      [`webhook-${suffix}`]
    );

    const order = await client.query(
      `INSERT INTO orders(
         user_id,total_piasters,customer_name,customer_mobile,
         customer_email,player_id
       )
       VALUES($1,10000,'Webhook Test','01000000000',$2,'test-player')
       RETURNING id`,
      [user.rows[0].id, `webhook-${suffix}@example.test`]
    );

    const reference = `t-${suffix.replaceAll('-', '')}`;
    const payment = await client.query(
      `INSERT INTO payments(order_id,provider,merchant_ref_num,status,amount_piasters)
       VALUES($1,'fawry',$2,'pending',10000)
       RETURNING id`,
      [order.rows[0].id, reference]
    );

    fixtures.push({
      userId: user.rows[0].id,
      productId: product.rows[0].id,
      orderId: order.rows[0].id
    });

    return {
      orderId: order.rows[0].id,
      reference,
      paymentId: payment.rows[0].id
    };
  }

  const callback = (reference, status, amount = '100.00') => ({
    merchantRefNumber: reference,
    orderStatus: status,
    orderAmount: amount,
    fawryRefNumber: 'test-provider-reference',
    paymentMethod: 'PAYATFAWRY'
  });

  try {
    await t.test('PAID is idempotent and a later FAILED cannot reverse it', async () => {
      const fixture = await createFixture();

      assert.deepEqual(
        await processFawryWebhook(callback(fixture.reference, 'PAID'), withTransaction),
        { ok: true }
      );

      await processFawryWebhook(
        callback(fixture.reference, 'PAID'),
        withTransaction
      );

      await processFawryWebhook(
        callback(fixture.reference, 'FAILED'),
        withTransaction
      );

      const result = await client.query(
        `SELECT p.status AS payment_status, o.payment_status AS order_payment_status,
                o.status AS order_status
         FROM payments p JOIN orders o ON o.id=p.order_id
         WHERE p.id=$1`,
        [fixture.paymentId]
      );

      assert.equal(result.rows[0].payment_status, 'paid');
      assert.equal(result.rows[0].order_payment_status, 'paid');
      assert.equal(result.rows[0].order_status, 'paid');
    });

    await t.test('amount mismatch does not change payment state', async () => {
      const fixture = await createFixture();

      const result = await processFawryWebhook(
        callback(fixture.reference, 'PAID', '99.99'),
        withTransaction
      );

      assert.deepEqual(result, { mismatch: true });

      const payment = await client.query(
        'SELECT status FROM payments WHERE id=$1',
        [fixture.paymentId]
      );
      assert.equal(payment.rows[0].status, 'pending');
    });

    await t.test('payment amount mismatch does not mark payment as paid', async () => {
      const fixture = await createFixture();

      await client.query(
        'UPDATE payments SET amount_piasters=9999 WHERE id=$1',
        [fixture.paymentId]
      );

      const result = await processFawryWebhook(
        callback(fixture.reference, 'PAID'),
        withTransaction
      );

      assert.deepEqual(result, { mismatch: true });

      const payment = await client.query(
        'SELECT status, amount_piasters FROM payments WHERE id=$1',
        [fixture.paymentId]
      );

      assert.equal(payment.rows[0].status, 'pending');
      assert.equal(Number(payment.rows[0].amount_piasters), 9999);
    });

    await t.test('unknown merchant reference is rejected', async () => {
      const result = await processFawryWebhook(
        callback(`unknown-${randomUUID()}`, 'PAID'),
        withTransaction
      );
      assert.deepEqual(result, { missing: true });
    });

    await t.test('an old FAILED callback does not fail a newer pending attempt', async () => {
      const fixture = await createFixture();
      const newerReference = `new-${randomUUID()}`;

      const newer = await client.query(
        `INSERT INTO payments(order_id,provider,merchant_ref_num,status,amount_piasters)
         VALUES($1,'fawry',$2,'pending',10000)
         RETURNING id`,
        [fixture.orderId, newerReference]
      );

      await processFawryWebhook(
        callback(fixture.reference, 'FAILED'),
        withTransaction
      );

      const result = await client.query(
        `SELECT o.payment_status,
                old_payment.status AS old_status,
                new_payment.status AS new_status
         FROM orders o
         JOIN payments old_payment ON old_payment.id=$2
         JOIN payments new_payment ON new_payment.id=$3
         WHERE o.id=$1`,
        [fixture.orderId, fixture.paymentId, newer.rows[0].id]
      );

      assert.equal(result.rows[0].old_status, 'failed');
      assert.equal(result.rows[0].new_status, 'pending');
      assert.equal(result.rows[0].payment_status, 'pending');
    });
  } finally {
    for (const fixture of fixtures) {
      await client.query('DELETE FROM payments WHERE order_id=$1', [fixture.orderId]);
      await client.query('DELETE FROM orders WHERE id=$1', [fixture.orderId]);
      await client.query('DELETE FROM products WHERE id=$1', [fixture.productId]);
      await client.query('DELETE FROM users WHERE id=$1', [fixture.userId]);
    }
    await client.end();
  }
});
