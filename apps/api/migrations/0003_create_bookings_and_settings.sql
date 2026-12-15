-- 予約と、教室の設定。時刻は UTC の固定長文字列。
-- status は、booked（予約済み）、waitlisted（キャンセル待ち）、cancelled（取り消し）。
CREATE TABLE bookings (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  slot_id      INTEGER NOT NULL REFERENCES slots (id),
  student_id   INTEGER NOT NULL REFERENCES users (id),
  status       TEXT    NOT NULL CHECK (status IN ('booked', 'waitlisted', 'cancelled')),
  created_at   TEXT    NOT NULL,
  cancelled_at TEXT
);

-- 同じ枠を、同じ生徒が有効な状態で 2 つ持てない（挿入時の判定をすり抜けても、ここで止まる）
CREATE UNIQUE INDEX bookings_active_unique ON bookings (slot_id, student_id)
  WHERE status != 'cancelled';
CREATE INDEX bookings_student ON bookings (student_id, status);
CREATE INDEX bookings_slot ON bookings (slot_id, status, id);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- キャンセルできる期限（授業の開始の何時間前まで）
INSERT INTO settings (key, value) VALUES ('cancel_deadline_hours', '24');
