"""FastAPI アプリ本体。Workers の実行環境（`workers` モジュール）には依存しない。

D1 のバインディングは、Workers のランタイムが `request.scope["env"]` に入れる。
D1 には db.py を通して触るので、テストでは `env.DB` を sqlite3 で模倣したものに差し替えられる。
"""

from fastapi import FastAPI, Request

import bookings
import errors
import settings
import slots
import subjects
import users
from db import fetch_one

app = FastAPI(title="juku-scheduler API", docs_url="/api/docs", openapi_url="/api/openapi.json")
errors.install(app)
app.include_router(users.router)
app.include_router(subjects.router)
app.include_router(slots.router)
app.include_router(bookings.router)
app.include_router(settings.router)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/health/db")
async def health_db(request: Request) -> dict[str, object]:
    """D1 に届くことの確認（疎通だけ。業務のデータには触れない）。"""
    row = await fetch_one(request.scope["env"], "SELECT 1 AS ok")
    return {"status": "ok", "db": row}
