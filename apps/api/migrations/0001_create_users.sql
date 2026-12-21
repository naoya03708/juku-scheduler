-- 利用者。Access でログインしたメールアドレスで引く。ロールは admin / teacher / student。
-- 時刻は UTC の固定長文字列（YYYY-MM-DDTHH:MM:SSZ）。文字列のまま大小を比べるので、形は CHECK で守る
-- （strftime で同じ形に直して一致するか。ありえない日時も弾く。D1 は長い GLOB を受け付けないので、GLOB は使わない）。
-- 作成時刻は既定で DB が入れる（アプリを通らずに入れた行も、同じ形になる）。
CREATE TABLE users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  -- 引くときは小文字で比べるので、小文字だけを受け付ける
  email      TEXT    NOT NULL UNIQUE CHECK (email = lower(email) AND email LIKE '%_@_%'),
  name       TEXT    NOT NULL CHECK (trim(name) != ''),
  role       TEXT    NOT NULL CHECK (role IN ('admin', 'teacher', 'student')),
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    CHECK (strftime('%Y-%m-%dT%H:%M:%SZ', created_at) IS created_at)
);
