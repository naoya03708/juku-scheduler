# api

Python Worker（FastAPI）と D1。devcontainer の中で、このディレクトリで作業する。

```sh
uv sync                    # 依存を入れる（Python 3.14。Workers の実行環境に合わせている）
uv run pytest              # テスト（D1 は差し替え）
uv run ruff check . && uv run ruff format --check .
uv run pywrangler dev      # http://localhost:8787（ローカルの D1 を使う）
```

- `wrangler.jsonc` の `assets` で、画面（`../web/dist`）も同じ Worker から配る。`dist` が無いと起動しないので、先に `apps/web` で `npm run build` しておく。
- `src/app.py` アプリ本体（Workers に依存しない）。`src/main.py` は Workers のエントリポイント。
- D1 は `request.scope["env"].DB` で触る。
- `/api/health`（アプリ）、`/api/health/db`（D1 への疎通）。

## 認証と権限

- ログインは Cloudflare Access。API は `Cf-Access-Jwt-Assertion` の JWT を検証する（`src/auth.py`、署名は WebCrypto で `src/webcrypto.py`）。検証するのは、署名（RS256 だけ）、`aud`、`iss`、`exp` / `nbf`、メールアドレス。
- メールアドレスで `users` を引く。未登録・無効なら 403、トークンなし・不正なら 401。ロールの判定は `src/deps.py` の `require_role(...)` に集める。
- 設定（リポジトリには書かない。`wrangler` の vars / secrets で渡す）：`ACCESS_TEAM_DOMAIN`（`<チーム>.cloudflareaccess.com`）、`ACCESS_AUD`（Access のアプリの AUD タグ）。`ACCESS_CERTS_URL` は、公開鍵の取得先を変えるときだけ（テスト用）。
- 設定が足りないときは、認証を通さず 500 で拒否する。

### ローカル開発

```sh
cp .dev.vars.example .dev.vars                         # DEV_NO_AUTH=true と DEV_EMAIL（localhost のときだけ効く）
npx wrangler d1 migrations apply DB --local            # スキーマ
npx wrangler d1 execute DB --local --file dev/seed.sql # 開発用の管理者（dev@example.com）
uv run pywrangler dev
```

### 最初の管理者（本番・dev 環境）

利用者の登録は管理者だけができるので、最初の 1 人は、D1 に直接入れる。API トークンは GitHub Secrets だけにあるので、Cloudflare のダッシュボードの D1（`juku-scheduler-dev` など）のコンソールで実行する（メールはリポジトリにも残さない）。

```sql
INSERT INTO users (email, name, role) VALUES ('<メール（小文字）>', '<名前>', 'admin');
```

`active` と `created_at` は DB の既定値が入る。メールは小文字だけを受け付ける（大文字が混ざると CHECK で弾かれる）。

Access は、`infra/secrets.enc.yaml` の `allowed_emails` に載せたメールだけを通す（`infra/README.md`）。そのうえで、この `users` に登録された有効な人だけが使える。最初の管理者のメールも、`allowed_emails` に入れておく。
