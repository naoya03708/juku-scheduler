"""D1 の薄い補助。Workers では結果が JS のオブジェクトで返るので、Python の値に直す。

テストでは `env.DB` を sqlite3 で模倣したもの（tests/fake_d1.py）に差し替える。
SQL は素の文字列で書き、値は必ず `?` で束縛する（文字列の連結はしない）。
"""

from datetime import UTC, datetime


def _py(value):
    return value.to_py() if hasattr(value, "to_py") else value


def _statement(env, sql: str, params: tuple):
    stmt = env.DB.prepare(sql)
    return stmt.bind(*params) if params else stmt


async def fetch_one(env, sql: str, *params) -> dict | None:
    return _py(await _statement(env, sql, params).first())


async def fetch_all(env, sql: str, *params) -> list[dict]:
    result = await _statement(env, sql, params).all()
    return _py(result.results) or []


async def execute(env, sql: str, *params) -> dict:
    """書き込み。`last_row_id` と `changes` を含む meta を返す。"""
    result = await _statement(env, sql, params).run()
    return _py(result.meta) or {}


def utc_now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
