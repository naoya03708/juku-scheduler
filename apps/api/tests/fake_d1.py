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
        cur = self._conn.execute(self._sql, self._params)
        self._conn.commit()
        return SimpleNamespace(meta={"changes": cur.rowcount, "last_row_id": cur.lastrowid})


class FakeD1:
    def __init__(self):
        self._conn = sqlite3.connect(":memory:", check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        for path in sorted(MIGRATIONS.glob("*.sql")):
            self._conn.executescript(path.read_text())

    def prepare(self, sql: str) -> _Statement:
        return _Statement(self._conn, sql)

    def seed_user(self, email: str, name: str, role: str, active: bool = True) -> int:
        cur = self._conn.execute(
            "INSERT INTO users (email, name, role, active, created_at) VALUES (?, ?, ?, ?, ?)",
            (email, name, role, int(active), "2026-01-01T00:00:00Z"),
        )
        self._conn.commit()
        return cur.lastrowid
