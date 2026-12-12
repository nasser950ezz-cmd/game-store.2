import test from 'node:test';
import assert from 'node:assert/strict';
import { persistCatalog } from '../src/catalog.js';

function makeDatabase() {
  const calls = [];
  let nextId = 100;
  let rolledBack = false;

  const withTransaction = async callback => {
    try {
      return await callback({
        query: async (sql, params = []) => {
          calls.push({ sql, params });

          if (sql.includes('RETURNING id')) {
            return { rows: [{ id: nextId++ }] };
          }

          if (sql.includes('RETURNING catalog')) {
            return { rows: [{ catalog: JSON.parse(params[0]) }] };
          }

          return { rows: [], rowCount: 1 };
        }
      });
    } catch (error) {
      rolledBack = true;
      throw error;
    }
  };

  return { calls, withTransaction, wasRolledBack: () => rolledBack };
}

function sampleCatalog() {
  return [{
    id: 'pubg',
    name: 'PUBG',
    currency: 'UC',
    inputLabel: 'Player ID',
    packages: [
      { id: '60', amount: '60 UC', price: 50 },
      { id: '325', amount: '325 UC', price: 200 }
    ]
  }];
}

test('catalog save locks first, saves products, then stores catalog', async () => {
  const db = makeDatabase();
  const catalog = sampleCatalog();

  const result = await persistCatalog(catalog, db.withTransaction);

  assert.match(db.calls[0].sql, /pg_advisory_xact_lock/);
  assert.equal(db.calls.filter(c => c.sql.includes('RETURNING id')).length, 2);
  assert.ok(db.calls.some(c => c.sql.includes('UPDATE products SET active=false')));
  assert.ok(db.calls.some(c => c.sql.includes('INSERT INTO storefront_catalog')));
  assert.deepEqual(result, catalog);
  assert.equal(catalog[0].packages[0].productId, '100');
  assert.equal(catalog[0].packages[1].productId, '101');
});

test('empty catalog disables existing game top-ups and saves empty catalog', async () => {
  const db = makeDatabase();

  const result = await persistCatalog([], db.withTransaction);

  assert.deepEqual(result, []);
  assert.ok(db.calls.some(c =>
    c.sql.includes('UPDATE products SET active=false') &&
    !c.sql.includes('ANY')
  ));
  assert.ok(db.calls.some(c => c.sql.includes('INSERT INTO storefront_catalog')));
});

test('duplicate normalized product slugs reject and roll back', async () => {
  const db = makeDatabase();
  const catalog = [
    { ...sampleCatalog()[0], id: 'game!' },
    { ...sampleCatalog()[0], id: 'game?' }
  ];

  await assert.rejects(
    persistCatalog(catalog, db.withTransaction),
    error => error.status === 400
  );

  assert.equal(db.wasRolledBack(), true);
  assert.equal(db.calls.filter(c => c.sql.includes('INSERT INTO storefront_catalog')).length, 0);
});

test('invalid package price rejects before product insertion', async () => {
  const db = makeDatabase();
  const catalog = sampleCatalog();
  catalog[0].packages[0].price = 0;

  await assert.rejects(
    persistCatalog(catalog, db.withTransaction),
    error => error.status === 400
  );

  assert.equal(db.calls.filter(c => c.sql.includes('RETURNING id')).length, 0);
  assert.equal(db.wasRolledBack(), true);
});
