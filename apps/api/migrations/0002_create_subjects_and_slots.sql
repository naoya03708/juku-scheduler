-- 科目、先生の担当科目、授業枠。時刻は UTC の固定長文字列（YYYY-MM-DDTHH:MM:SSZ）。
-- 文字列のまま大小を比べるので、形は CHECK で守る。作成時刻は既定で DB が入れる。
CREATE TABLE subjects (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  name   TEXT    NOT NULL UNIQUE CHECK (trim(name) != ''),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

CREATE TABLE teacher_subjects (
  teacher_id INTEGER NOT NULL REFERENCES users (id),
  subject_id INTEGER NOT NULL REFERENCES subjects (id),
  PRIMARY KEY (teacher_id, subject_id)
);

-- 授業枠の実体。毎週の繰り返しは、作成時に枠として展開し、同じ series_key を付ける
-- （枠ごとの変更・中止ができるよう、繰り返しの定義そのものは持たない）。
CREATE TABLE slots (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id INTEGER NOT NULL REFERENCES users (id),
  subject_id INTEGER NOT NULL REFERENCES subjects (id),
  series_key TEXT,
  starts_at  TEXT    NOT NULL
    CHECK (strftime('%Y-%m-%dT%H:%M:%SZ', starts_at) IS starts_at),
  ends_at    TEXT    NOT NULL
    CHECK (strftime('%Y-%m-%dT%H:%M:%SZ', ends_at) IS ends_at),
  capacity   INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 30),
  status     TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'cancelled')),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    CHECK (strftime('%Y-%m-%dT%H:%M:%SZ', created_at) IS created_at),
  CHECK (starts_at < ends_at)
);

CREATE INDEX slots_teacher_starts ON slots (teacher_id, starts_at);
CREATE INDEX slots_starts ON slots (starts_at, id);
