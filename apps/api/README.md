# api

Python Worker（FastAPI）と D1。devcontainer の中で、このディレクトリで作業する。

```sh
uv sync                    # 依存を入れる（Python 3.14。Workers の実行環境に合わせている）
uv run pytest              # テスト（D1 は差し替え）
uv run ruff check . && uv run ruff format --check .
uv run pywrangler dev      # http://localhost:8787（ローカルの D1 を使う）
```

- `src/app.py` アプリ本体（Workers に依存しない）。`src/main.py` は Workers のエントリポイント。
- D1 は `request.scope["env"].DB` で触る。
- `/api/health`（アプリ）、`/api/health/db`（D1 への疎通）。
