-- 利用者。Access でログインしたメールアドレスで引く。ロールは admin / teacher / student。
-- 時刻は UTC の固定長文字列（YYYY-MM-DDTHH:MM:SSZ）。
CREATE TABLE users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT    NOT NULL UNIQUE,
  name       TEXT    NOT NULL,
  role       TEXT    NOT NULL CHECK (role IN ('admin', 'teacher', 'student')),
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT    NOT NULL
);
