"""テーブルの定義そのもの（既定値と CHECK）。アプリを通らずに入れた行でも、形が守られることを確かめる。"""

import re
import sqlite3

import pytest
from fake_d1 import FakeD1

TIME = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
T0 = "2026-12-21T09:00:00Z"
T1 = "2026-12-21T10:00:00Z"


@pytest.fixture
def db():
    d = FakeD1()
    d.execute("INSERT INTO users (email, name, role) VALUES ('t@example.com', 'T', 'teacher')")
    d.execute("INSERT INTO users (email, name, role) VALUES ('s@example.com', 'S', 'student')")
    d.execute("INSERT INTO subjects (name) VALUES ('数学')")
    return d


def one(db, sql, *params):
    return db.execute(sql, *params).fetchone()[0]


def test_created_at_is_filled_in_by_the_database(db):
    db.execute(
        "INSERT INTO slots (teacher_id, subject_id, starts_at, ends_at, capacity) "
        "VALUES (1, 1, ?, ?, 2)",
        T0,
        T1,
    )
    db.execute("INSERT INTO bookings (slot_id, student_id, status) VALUES (1, 2, 'booked')")
    for table in ("users", "slots", "bookings"):
        assert TIME.match(one(db, f"SELECT created_at FROM {table} LIMIT 1"))


@pytest.mark.parametrize(
    "sql",
    [
        "INSERT INTO users (email, name, role) VALUES ('Admin@example.com', 'A', 'admin')",
        "INSERT INTO users (email, name, role) VALUES ('not-an-email', 'A', 'admin')",
        "INSERT INTO users (email, name, role) VALUES ('a@example.com', '  ', 'admin')",
        (
            "INSERT INTO users (email, name, role, created_at) "
            "VALUES ('a@example.com', 'A', 'admin', '2026-12-21 09:00:00')"
        ),
        "INSERT INTO subjects (name) VALUES ('')",
        (
            "INSERT INTO slots (teacher_id, subject_id, starts_at, ends_at, capacity) "
            "VALUES (1, 1, '2026-02-30T09:00:00Z', '2026-02-30T10:00:00Z', 2)"
        ),
        (
            "INSERT INTO slots (teacher_id, subject_id, starts_at, ends_at, capacity) "
            "VALUES (1, 1, '2026-12-21T09:00', '2026-12-21T10:00', 2)"
        ),
    ],
    ids=[
        "uppercase email",
        "no at sign",
        "blank name",
        "time with a space",
        "blank subject",
        "impossible date",
        "time without seconds",
    ],
)
def test_malformed_rows_are_rejected(db, sql):
    with pytest.raises(sqlite3.IntegrityError):
        db.execute(sql)


@pytest.mark.parametrize(
    ("status", "cancelled_at", "ok"),
    [
        ("booked", None, True),
        ("waitlisted", None, True),
        ("cancelled", T1, True),
        ("cancelled", None, False),
        ("booked", T1, False),
    ],
)
def test_cancelled_at_matches_the_status(db, status, cancelled_at, ok):
    db.execute(
        "INSERT INTO slots (teacher_id, subject_id, starts_at, ends_at, capacity) "
        "VALUES (1, 1, ?, ?, 2)",
        T0,
        T1,
    )
    sql = "INSERT INTO bookings (slot_id, student_id, status, cancelled_at) VALUES (1, 2, ?, ?)"
    if ok:
        db.execute(sql, status, cancelled_at)
    else:
        with pytest.raises(sqlite3.IntegrityError):
            db.execute(sql, status, cancelled_at)
