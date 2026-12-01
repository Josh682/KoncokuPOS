-- 0008_auth_token_version.sql
-- Support immediate JWT revocation upon user password changes or account deactivation

ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1 CHECK (token_version >= 1);
