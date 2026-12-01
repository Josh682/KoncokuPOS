-- Append-only void tracking for expenses (Hukum Invarian 3: no DELETE, no amount UPDATE)
ALTER TABLE expenses ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'VOIDED'));
ALTER TABLE expenses ADD COLUMN voided_at INTEGER;
ALTER TABLE expenses ADD COLUMN voided_by TEXT REFERENCES users(id);
ALTER TABLE expenses ADD COLUMN voided_by_name_snapshot TEXT;

CREATE INDEX IF NOT EXISTS idx_expenses_status_created_at ON expenses(status, created_at DESC);
