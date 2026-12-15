-- ローカル開発用の利用者。`.dev.vars` の DEV_EMAIL と同じメールで入る（実在のアドレスは使わない）。
INSERT OR IGNORE INTO users (email, name, role, active, created_at)
VALUES ('dev@example.com', 'Dev Admin', 'admin', 1, '2026-01-01T00:00:00Z');
