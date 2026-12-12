export async function persistCatalog(catalog, withTransaction) {
  return withTransaction(async client => {
    // Serialize catalog writes across concurrent admin requests.
    await client.query('SELECT pg_advisory_xact_lock(20261212, 1)');

    const activeSlugs = [];
    const seenSlugs = new Set();

    for (const game of catalog) {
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
      [JSON.stringify(catalog)]
    );

    return saved.rows[0].catalog;
  });
}
