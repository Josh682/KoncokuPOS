-- 0006_receivable_payment_qris.sql
-- Allows QRIS alongside CASH and TRANSFER in receivable_payments (for Tempo down-payments via QRIS)

PRAGMA defer_foreign_keys = ON;

CREATE TABLE receivable_payments_v6 (
    id TEXT PRIMARY KEY, -- UUIDv7
    transaction_id TEXT NOT NULL REFERENCES transactions(id),
    idempotency_key TEXT UNIQUE NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    payment_date TEXT NOT NULL CHECK (length(payment_date) = 10), -- YYYY-MM-DD (WIB)
    payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'QRIS', 'TRANSFER')),
    notes TEXT,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_by_name_snapshot TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

INSERT INTO receivable_payments_v6 (
    id, transaction_id, idempotency_key, amount, payment_date,
    payment_method, notes, created_by, created_by_name_snapshot, created_at
)
SELECT
    id, transaction_id, idempotency_key, amount, payment_date,
    payment_method, notes, created_by, created_by_name_snapshot, created_at
FROM receivable_payments;

DROP TRIGGER IF EXISTS trg_prevent_receivable_overpayment;
DROP TABLE receivable_payments;
ALTER TABLE receivable_payments_v6 RENAME TO receivable_payments;

CREATE INDEX IF NOT EXISTS idx_rec_pay_tx_date ON receivable_payments(transaction_id, payment_date ASC, created_at ASC);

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
