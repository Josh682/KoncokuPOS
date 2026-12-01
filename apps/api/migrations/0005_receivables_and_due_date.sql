-- 0005_receivables_and_due_date.sql
-- Koncoku POS — Penjualan Tempo, Tanggal Jatuh Tempo, & Daftar Piutang
-- Upgrades D1 / SQLite database without losing existing transaction data.

PRAGMA defer_foreign_keys = ON;

-- 1. Rebuild transactions to allow payment_method = 'TEMPO' and add due_date (YYYY-MM-DD WIB)
CREATE TABLE transactions_v5 (
    id TEXT PRIMARY KEY, -- UUIDv7
    idempotency_key TEXT UNIQUE NOT NULL,
    invoice_number TEXT UNIQUE NOT NULL,
    cashier_id TEXT NOT NULL REFERENCES users(id),
    customer_id TEXT REFERENCES customers(id),
    customer_name_snapshot TEXT,
    customer_phone_snapshot TEXT,
    customer_membership_snapshot TEXT CHECK (
        customer_membership_snapshot IN ('KONCO', 'KOMPENI')
        OR customer_membership_snapshot IS NULL
    ),
    order_type TEXT NOT NULL DEFAULT 'DINE_IN' CHECK (order_type IN ('DINE_IN', 'TAKEAWAY')),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('QRIS', 'CASH', 'TRANSFER', 'TEMPO')),
    payment_reference TEXT,
    due_date TEXT CHECK (due_date IS NULL OR length(due_date) = 10),
    subtotal_before_discount INTEGER CHECK (subtotal_before_discount >= 0),
    discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    discount_id TEXT REFERENCES discounts(id),
    total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
    total_cost_amount INTEGER NOT NULL CHECK (total_cost_amount >= 0),
    cash_received INTEGER,
    change_amount INTEGER,
    status TEXT NOT NULL CHECK (status IN ('COMPLETED', 'VOID_PENDING', 'VOIDED')),
    order_status TEXT NOT NULL DEFAULT 'PROCESSING' CHECK (order_status IN ('PROCESSING', 'COMPLETED')),
    order_completed_at INTEGER,
    voided_at INTEGER,
    void_reason TEXT,
    void_approved_by TEXT CHECK (void_approved_by IN ('OTP_ENTRY', 'ONE_CLICK_LINK') OR void_approved_by IS NULL),
    created_at INTEGER NOT NULL
);

INSERT INTO transactions_v5 (
    id, idempotency_key, invoice_number, cashier_id, customer_id,
    customer_name_snapshot, customer_phone_snapshot, customer_membership_snapshot,
    order_type, payment_method, payment_reference, due_date,
    subtotal_before_discount, discount_amount, discount_id,
    total_amount, total_cost_amount, cash_received, change_amount,
    status, order_status, order_completed_at,
    voided_at, void_reason, void_approved_by, created_at
)
SELECT
    id, idempotency_key, invoice_number, cashier_id, customer_id,
    customer_name_snapshot, customer_phone_snapshot, customer_membership_snapshot,
    COALESCE(order_type, 'DINE_IN'), payment_method, payment_reference, NULL,
    subtotal_before_discount, COALESCE(discount_amount, 0), discount_id,
    total_amount, total_cost_amount, cash_received, change_amount,
    status, COALESCE(order_status, 'PROCESSING'), order_completed_at,
    voided_at, void_reason, void_approved_by, created_at
FROM transactions;

DROP TABLE transactions;
ALTER TABLE transactions_v5 RENAME TO transactions;

CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_invoice ON transactions(invoice_number);
CREATE INDEX IF NOT EXISTS idx_transactions_tempo_due ON transactions(payment_method, status, due_date);

-- 2. Append-Only Receivable Payments Ledger (Pelunasan / Cicilan Piutang)
CREATE TABLE IF NOT EXISTS receivable_payments (
    id TEXT PRIMARY KEY, -- UUIDv7
    transaction_id TEXT NOT NULL REFERENCES transactions(id),
    idempotency_key TEXT UNIQUE NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    payment_date TEXT NOT NULL CHECK (length(payment_date) = 10), -- YYYY-MM-DD (WIB)
    payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'TRANSFER')),
    notes TEXT,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_by_name_snapshot TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rec_pay_tx_date ON receivable_payments(transaction_id, payment_date ASC, created_at ASC);

-- Trigger Anti-Overpayment & Anti-Voided Payment (Perlindungan Konkurensi Edge)
CREATE TRIGGER IF NOT EXISTS trg_prevent_receivable_overpayment
BEFORE INSERT ON receivable_payments
FOR EACH ROW
BEGIN
    SELECT CASE
        WHEN (SELECT status FROM transactions WHERE id = NEW.transaction_id) = 'VOIDED' THEN
            RAISE(ABORT, 'RECEIVABLE_VOIDED: Tidak dapat mencatat pembayaran pada nota yang dibatalkan')
        WHEN (
            COALESCE((SELECT SUM(amount) FROM receivable_payments WHERE transaction_id = NEW.transaction_id), 0)
            + NEW.amount
        ) > COALESCE((SELECT total_amount FROM transactions WHERE id = NEW.transaction_id), 0) THEN
            RAISE(ABORT, 'PAYMENT_EXCEEDS_REMAINING: Jumlah pembayaran melebihi sisa tagihan')
    END;
END;

-- 3. Append-Only Audit Log for Due Date Changes
CREATE TABLE IF NOT EXISTS due_date_logs (
    id TEXT PRIMARY KEY, -- UUIDv7
    transaction_id TEXT NOT NULL REFERENCES transactions(id),
    old_due_date TEXT,
    new_due_date TEXT NOT NULL CHECK (length(new_due_date) = 10),
    reason TEXT,
    changed_by TEXT NOT NULL REFERENCES users(id),
    changed_by_name_snapshot TEXT NOT NULL,
    changed_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_due_date_logs_tx ON due_date_logs(transaction_id, changed_at DESC);
