-- 0002_v2_features.sql
-- Koncoku POS v2 Schema Migration (11 Core & Ledger Tables)
-- Upgrades D1 / SQLite database from 0001_init_schema.sql without losing existing data.

PRAGMA defer_foreign_keys = ON;

-- 1. Users: add username & password_hash (PIN kept nullable/legacy)
ALTER TABLE users ADD COLUMN username TEXT;
ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT '';

UPDATE users
SET username = CASE
    WHEN role = 'OWNER' AND id = '01931000-0000-7000-8000-000000000001' THEN 'owner'
    WHEN id = '01931000-0000-7000-8000-000000000002' THEN 'kasir'
    ELSE 'user_' || lower(substr(replace(id, '-', ''), -10))
  END
WHERE username IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username COLLATE NOCASE);

CREATE TRIGGER IF NOT EXISTS trg_users_username_required
BEFORE INSERT ON users
FOR EACH ROW
WHEN NEW.username IS NULL OR trim(NEW.username) = ''
BEGIN
    SELECT RAISE(ABORT, 'USERNAME_REQUIRED: Username wajib diisi');
END;

-- 2. Attendance Logs (Append-Only Silent Cashier Login Audit)
CREATE TABLE IF NOT EXISTS attendance_logs (
    id TEXT PRIMARY KEY, -- UUIDv7
    user_id TEXT NOT NULL REFERENCES users(id),
    username_snapshot TEXT NOT NULL,
    name_snapshot TEXT NOT NULL,
    login_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attendance_login_at ON attendance_logs(login_at DESC, user_id);

-- 3. Discounts & Promotions (Per Menu / Per Keranjang, Rupiah / Persen)
CREATE TABLE IF NOT EXISTS discounts (
    id TEXT PRIMARY KEY, -- UUIDv7
    name TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('PRODUCT', 'CART')),
    product_id TEXT REFERENCES products(id),
    discount_type TEXT NOT NULL CHECK (discount_type IN ('FIXED', 'PERCENTAGE')),
    discount_value INTEGER NOT NULL CHECK (discount_value > 0),
    start_at INTEGER NOT NULL,
    end_at INTEGER NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK (end_at > start_at),
    CHECK ((scope = 'PRODUCT' AND product_id IS NOT NULL) OR (scope = 'CART' AND product_id IS NULL)),
    CHECK (discount_type = 'FIXED' OR discount_value <= 100)
);

CREATE INDEX IF NOT EXISTS idx_discounts_active_period ON discounts(is_active, start_at, end_at);

-- 4. Expenses (Append-Only Operational / Ad-Hoc Shift Expenses)
CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY, -- UUIDv7
    idempotency_key TEXT UNIQUE NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'OPERATIONAL' CHECK (category IN ('OPERATIONAL', 'SUPPLIES', 'OTHER')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'QRIS', 'TRANSFER')),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_by_name_snapshot TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expenses_created_at ON expenses(created_at DESC);

-- 5. Customers: B2C (KONCO) & B2B (KOMPENI) Membership
ALTER TABLE customers ADD COLUMN membership_type TEXT NOT NULL DEFAULT 'KONCO'
    CHECK (membership_type IN ('KONCO', 'KOMPENI'));

CREATE INDEX IF NOT EXISTS idx_customers_membership_spent ON customers(membership_type, total_spent DESC);

-- 6. Transactions: Order Type, Membership Snapshot, & Discount Metadata
ALTER TABLE transactions ADD COLUMN order_type TEXT NOT NULL DEFAULT 'DINE_IN'
    CHECK (order_type IN ('DINE_IN', 'TAKEAWAY'));
ALTER TABLE transactions ADD COLUMN customer_membership_snapshot TEXT
    CHECK (customer_membership_snapshot IN ('KONCO', 'KOMPENI') OR customer_membership_snapshot IS NULL);
ALTER TABLE transactions ADD COLUMN subtotal_before_discount INTEGER
    CHECK (subtotal_before_discount >= 0);
ALTER TABLE transactions ADD COLUMN discount_amount INTEGER NOT NULL DEFAULT 0
    CHECK (discount_amount >= 0);
ALTER TABLE transactions ADD COLUMN discount_id TEXT REFERENCES discounts(id);

UPDATE transactions
SET subtotal_before_discount = total_amount
WHERE subtotal_before_discount IS NULL;

-- 7. Transaction Items: Rebuild to allow NULL product_id for 1-cart Custom Menu items
CREATE TABLE transaction_items_v2 (
    id TEXT PRIMARY KEY, -- UUIDv7
    transaction_id TEXT NOT NULL REFERENCES transactions(id),
    product_id TEXT REFERENCES products(id), -- NULL when is_custom_item = 1
    sku_snapshot TEXT NOT NULL, -- 'CUSTOM' when is_custom_item = 1
    is_custom_item INTEGER NOT NULL DEFAULT 0 CHECK (is_custom_item IN (0, 1)),
    product_name_snapshot TEXT NOT NULL,
    category_snapshot TEXT NOT NULL,
    qty REAL NOT NULL CHECK (qty > 0),
    base_price_snapshot INTEGER NOT NULL CHECK (base_price_snapshot >= 0),
    discount_amount_snapshot INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount_snapshot >= 0),
    sell_price_snapshot INTEGER NOT NULL CHECK (sell_price_snapshot >= 0),
    cost_price_snapshot INTEGER NOT NULL CHECK (cost_price_snapshot >= 0),
    subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
    CHECK (
        (is_custom_item = 1 AND product_id IS NULL AND sku_snapshot = 'CUSTOM')
        OR (is_custom_item = 0 AND product_id IS NOT NULL)
    )
);

INSERT INTO transaction_items_v2 (
    id, transaction_id, product_id, sku_snapshot, is_custom_item,
    product_name_snapshot, category_snapshot, qty,
    base_price_snapshot, discount_amount_snapshot, sell_price_snapshot,
    cost_price_snapshot, subtotal
)
SELECT
    ti.id,
    ti.transaction_id,
    ti.product_id,
    COALESCE(p.sku, 'UNKNOWN'),
    0,
    ti.product_name_snapshot,
    ti.category_snapshot,
    ti.qty,
    ti.sell_price_snapshot,
    0,
    ti.sell_price_snapshot,
    ti.cost_price_snapshot,
    ti.subtotal
FROM transaction_items ti
LEFT JOIN products p ON p.id = ti.product_id;

DROP TABLE transaction_items;
ALTER TABLE transaction_items_v2 RENAME TO transaction_items;
CREATE INDEX IF NOT EXISTS idx_tx_items_tx_id ON transaction_items(transaction_id);
