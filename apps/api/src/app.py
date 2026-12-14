"""FastAPI アプリ本体。Workers の実行環境（`workers` モジュール）には依存しない。

D1 のバインディングは、Workers のランタイムが `request.scope["env"]` に入れる。
ここでは `env.DB` の `prepare(...).first()` だけを使うので、テストでは差し替えられる。
"""

from fastapi import FastAPI, Request

app = FastAPI(title="juku-scheduler API", docs_url="/api/docs", openapi_url="/api/openapi.json")


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/health/db")
async def health_db(request: Request) -> dict[str, object]:
    """D1 に届くことの確認（疎通だけ。業務のデータには触れない）。"""
    env = request.scope["env"]
    row = await env.DB.prepare("SELECT 1 AS ok").first()
    return {"status": "ok", "db": row.to_py() if hasattr(row, "to_py") else row}
