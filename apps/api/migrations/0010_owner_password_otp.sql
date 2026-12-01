-- 0010_owner_password_otp.sql
-- Security gate for Owner password updates via 6-digit Telegram OTP (mirrors void_requests security)

CREATE TABLE IF NOT EXISTS owner_password_otp_requests (
    id TEXT PRIMARY KEY, -- UUIDv7
    user_id TEXT NOT NULL REFERENCES users(id),
    otp_hash TEXT NOT NULL, -- SHA-256 hex of 6-digit numeric OTP
    otp_attempts INTEGER NOT NULL DEFAULT 0 CHECK (otp_attempts >= 0),
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'EXPIRED', 'REJECTED')),
    expires_at INTEGER NOT NULL,
    resolved_at INTEGER,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_owner_pw_otp_user_status
    ON owner_password_otp_requests(user_id, status, expires_at DESC);
