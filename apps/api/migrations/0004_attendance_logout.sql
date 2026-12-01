-- Add logout_at column to attendance_logs for silent cashier login & logout tracking
ALTER TABLE attendance_logs ADD COLUMN logout_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_attendance_user_logout ON attendance_logs(user_id, logout_at, login_at DESC);
