"""D1 の `env.DB` を sqlite3 で模倣する。db.py が使う範囲（prepare / bind / first / all / run）だけ。

D1 との違い（`batch` の挙動など）は、ここでは確かめられない。
重要な整合性は、`wrangler dev` のローカルの D1 でも確かめる（docs/design.md の 7）。
"""

import sqlite3
from pathlib import Path
from types import SimpleNamespace

MIGRATIONS = Path(__file__).resolve().parent.parent / "migrations"


class _Statement:
    def __init__(self, conn: sqlite3.Connection, sql: str):
        self._conn = conn
        self._sql = sql
        self._params: tuple = ()

    def bind(self, *params):
        self._params = params
        return self

    async def first(self):
        row = self._conn.execute(self._sql, self._params).fetchone()
        return dict(row) if row is not None else None

    async def all(self):
        rows = self._conn.execute(self._sql, self._params).fetchall()
        return SimpleNamespace(results=[dict(r) for r in rows])

    async def run(self):
        before = self._conn.total_changes
        cur = self._conn.execute(self._sql, self._params)
        self._conn.commit()
        # WITH で始まる INSERT は rowcount が -1 になるので、変更の総数の差で数える
        changes = self._conn.total_changes - before
        return SimpleNamespace(meta={"changes": changes, "last_row_id": cur.lastrowid})


class FakeD1:
    def __init__(self):
        self._conn = sqlite3.connect(":memory:", check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        for path in sorted(MIGRATIONS.glob("*.sql")):
            self._conn.executescript(path.read_text())

    def prepare(self, sql: str) -> _Statement:
        return _Statement(self._conn, sql)

    async def batch(self, statements: list[_Statement]):
        """D1 の batch と同じく、1 つのトランザクションで実行し、失敗したら全部戻す。"""
        try:
            for stmt in statements:
                self._conn.execute(stmt._sql, stmt._params)
            self._conn.commit()
        except sqlite3.Error:
            self._conn.rollback()
            raise

    def seed_subject(self, name: str, active: bool = True) -> int:
        cur = self._conn.execute(
            "INSERT INTO subjects (name, active) VALUES (?, ?)", (name, int(active))
        )
        self._conn.commit()
        return cur.lastrowid

    def assign_subject(self, teacher_id: int, subject_id: int) -> None:
        self._conn.execute(
            "INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (?, ?)",
            (teacher_id, subject_id),
        )
        self._conn.commit()

    def seed_slot(
        self, teacher_id: int, subject_id: int, starts_at: str, ends_at: str, capacity: int = 1
    ) -> int:
        """API では作れない枠（過去、もうすぐ始まる）を直接入れる。"""
        cur = self._conn.execute(
            "INSERT INTO slots (teacher_id, subject_id, starts_at, ends_at, capacity, status, "
            "created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)",
            (teacher_id, subject_id, starts_at, ends_at, capacity, "2026-01-01T00:00:00Z"),
        )
        self._conn.commit()
        return cur.lastrowid

    def execute(self, sql: str, *params):
        cur = self._conn.execute(sql, params)
        self._conn.commit()
        return cur

    def seed_user(self, email: str, name: str, role: str, active: bool = True) -> int:
        cur = self._conn.execute(
            "INSERT INTO users (email, name, role, active, created_at) VALUES (?, ?, ?, ?, ?)",
            (email, name, role, int(active), "2026-01-01T00:00:00Z"),
        )
        self._conn.commit()
        return cur.lastrowid
