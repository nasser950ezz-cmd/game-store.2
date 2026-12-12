import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { persistCatalog } from '../src/catalog.js';

const { Client } = pg;

test('PostgreSQL catalog integration: save, update, deactivate and rollback', {
  skip: process.env.RUN_PG_INTEGRATION !== '1'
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
    user: process.env.PGUSER || undefined,
    password: process.env.PGPASSWORD || undefined
  });

  await client.connect();

  try {
    const identity = await client.query('SELECT current_database() AS name');
    assert.equal(identity.rows[0].name, 'nexus_store_test');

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

    await client.query("DELETE FROM products WHERE category='game-topup'");
    await client.query('DELETE FROM storefront_catalog WHERE id=1');

    await t.test('save catalog and create products', async () => {
      const input = [{
        id: 'integration-game',
        name: 'Integration Game',
        packages: [
          { id: 'small', amount: 'Small', price: 10 },
          { id: 'large', amount: 'Large', price: 25 }
        ]
      }];

      const saved = await persistCatalog(input, withTransaction);
      assert.equal(saved.length, 1);
      assert.ok(saved[0].packages.every(pkg => pkg.productId));

      const products = await client.query(
        "SELECT slug, price_piasters, active FROM products WHERE category='game-topup' ORDER BY slug"
      );

      assert.equal(products.rowCount, 2);
      assert.deepEqual(
        products.rows.map(row => Number(row.price_piasters)),
        [2500, 1000]
      );
      assert.ok(products.rows.every(row => row.active));
    });

    await t.test('update catalog and deactivate removed products', async () => {
      const before = await client.query(
        "SELECT id FROM products WHERE slug='topup-integration-game-small'"
      );

      const saved = await persistCatalog([{
        id: 'integration-game',
        name: 'Integration Game Updated',
        packages: [
          { id: 'small', amount: 'Small Updated', price: 12 }
        ]
      }], withTransaction);

      assert.ok(saved[0].packages[0].productId);

      const after = await client.query(
        "SELECT id, price_piasters, active FROM products WHERE slug='topup-integration-game-small'"
      );
      assert.equal(String(after.rows[0].id), String(before.rows[0].id));
      assert.equal(Number(after.rows[0].price_piasters), 1200);
      assert.equal(after.rows[0].active, true);

      const removed = await client.query(
        "SELECT active FROM products WHERE slug='topup-integration-game-large'"
      );
      assert.equal(removed.rows[0].active, false);
    });

    await t.test('rollback partial writes after invalid duplicate slug', async () => {
      const catalogBefore = await client.query(
        'SELECT catalog FROM storefront_catalog WHERE id=1'
      );
      const productsBefore = await client.query(
        "SELECT COUNT(*)::int AS count FROM products WHERE category='game-topup'"
      );

      await assert.rejects(
        persistCatalog([{
          id: 'integration-game',
          name: 'Rollback Test',
          packages: [
            { id: 'new-package', amount: 'New', price: 5 },
            { id: 'new package', amount: 'Duplicate', price: 6 }
          ]
        }], withTransaction),
        error => error.status === 400
      );

      const catalogAfter = await client.query(
        'SELECT catalog FROM storefront_catalog WHERE id=1'
      );
      const productsAfter = await client.query(
        "SELECT COUNT(*)::int AS count FROM products WHERE category='game-topup'"
      );

      assert.deepEqual(catalogAfter.rows[0].catalog, catalogBefore.rows[0].catalog);
      assert.equal(productsAfter.rows[0].count, productsBefore.rows[0].count);

      const partial = await client.query(
        "SELECT id FROM products WHERE slug='topup-integration-game-new-package'"
      );
      assert.equal(partial.rowCount, 0);
    });

    await client.query("DELETE FROM products WHERE category='game-topup'");
    await client.query('DELETE FROM storefront_catalog WHERE id=1');
  } finally {
    await client.end();
  }
});
