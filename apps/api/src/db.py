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


async def modify(env, sql: str, *params) -> dict:
    """書き込み。`last_row_id` と `changes` を含む meta を返す。"""
    result = await _statement(env, sql, params).run()
    return _py(result.meta) or {}


async def batch(env, statements: list[tuple[str, tuple]]) -> None:
    """複数の文を、1 つのトランザクションで実行する（D1 の batch。1 つでも失敗すると全部戻る）。

    Workers の Python は、バインディングを包んだ対象のリストを、そのまま JS の配列に直してくれる
    （自分で to_js や JS の配列に詰めると、参照が途中で壊れて失敗する）。
    """
    await env.DB.batch([_statement(env, sql, params) for sql, params in statements])


def utc_now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
