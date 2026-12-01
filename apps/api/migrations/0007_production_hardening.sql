-- 0007_production_hardening.sql
-- Production hardening:
-- 1. Atomic daily invoice sequence table (eliminates COUNT(*)+1 concurrency collisions)
-- 2. OTP brute-force attempt counter on void_requests
-- 3. Prevent receivable payments on VOID_PENDING transactions as well as VOIDED

CREATE TABLE IF NOT EXISTS invoice_counters (
    date_key TEXT PRIMARY KEY, -- YYMMDD (WIB)
    last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0)
);

ALTER TABLE void_requests ADD COLUMN otp_attempts INTEGER NOT NULL DEFAULT 0 CHECK (otp_attempts >= 0);

DROP TRIGGER IF EXISTS trg_prevent_receivable_overpayment;

CREATE TRIGGER IF NOT EXISTS trg_prevent_receivable_overpayment
BEFORE INSERT ON receivable_payments
FOR EACH ROW
BEGIN
    SELECT CASE
        WHEN (SELECT status FROM transactions WHERE id = NEW.transaction_id) IN ('VOIDED', 'VOID_PENDING') THEN
            RAISE(ABORT, 'RECEIVABLE_VOIDED: Tidak dapat mencatat pembayaran pada nota yang dibatalkan atau sedang proses void')
        WHEN (
            COALESCE((SELECT SUM(amount) FROM receivable_payments WHERE transaction_id = NEW.transaction_id), 0)
            + NEW.amount
        ) > COALESCE((SELECT total_amount FROM transactions WHERE id = NEW.transaction_id), 0) THEN
            RAISE(ABORT, 'PAYMENT_EXCEEDS_REMAINING: Jumlah pembayaran melebihi sisa tagihan')
    END;
END;
