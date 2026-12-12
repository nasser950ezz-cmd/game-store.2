CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id BIGSERIAL PRIMARY KEY,
  slug VARCHAR(120) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  category VARCHAR(80) NOT NULL DEFAULT 'games',
  price_piasters BIGINT NOT NULL CHECK (price_piasters >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'EGP' CHECK (currency = 'EGP'),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id BIGSERIAL PRIMARY KEY,
  public_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES users(id),
  status VARCHAR(24) NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment','paid','processing','completed','cancelled','refunded')),
  payment_status VARCHAR(24) NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid','pending','paid','failed','refunded')),
  currency CHAR(3) NOT NULL DEFAULT 'EGP',
  total_piasters BIGINT NOT NULL CHECK (total_piasters > 0),
  customer_name VARCHAR(100) NOT NULL,
  customer_mobile VARCHAR(20) NOT NULL,
  customer_email VARCHAR(254) NOT NULL,
  player_id VARCHAR(200) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES products(id),
  product_name VARCHAR(160) NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  unit_price_piasters BIGINT NOT NULL CHECK (unit_price_piasters >= 0),
  line_total_piasters BIGINT NOT NULL CHECK (line_total_piasters >= 0)
);

CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders(id),
  provider VARCHAR(24) NOT NULL,
  merchant_ref_num VARCHAR(40) NOT NULL UNIQUE,
  provider_ref_num VARCHAR(80),
  status VARCHAR(24) NOT NULL DEFAULT 'created'
    CHECK (status IN ('created','pending','paid','failed','expired','refunded')),
  amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
  provider_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS orders_user_created_idx ON orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_order_idx ON payments(order_id);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(status);


-- Storefront catalog is centrally managed; never trust browser-supplied prices.
CREATE TABLE IF NOT EXISTS storefront_catalog (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  catalog JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
