# juku-scheduler

塾向けのスケジュール管理アプリ。「生徒」「先生」「管理者」が使い、授業枠の設定と予約ができる。Cloudflare（Workers + D1 + Access）の無料枠で運用する。

要件は `docs/requirements.md`、設計は `docs/design.md`（これから書く）。迷ったらまずそこを読む。

## 構成（予定）

- `docs/` 要件定義、基本設計
- `infra/` Terragrunt + Terraform（`modules/`、`live/{dev,prod}/`）。Worker のコード本体は含めない
- `apps/api/` バックエンド。Python（FastAPI）の Python Worker + D1
- `apps/web/` フロントエンド。TypeScript の SPA（Vite）
- `.devcontainer/` 開発環境。ツールはすべてコンテナの中に入れ、Mac には入れない

## 約束ごと

- **ユーザー分離**：生徒と先生は、自分に関係するデータだけを見られる。権限の判定は API の共通部分で行い、他人の ID は 404 を返す
- **予約の整合性**：定員と二重予約の判定は、1 つの SQL 文の中の条件か、D1 の `batch`（1 つのトランザクション）で行う（`docs/design.md` の 4）
- **時刻**：UTC の固定長文字列で保存し、表示と集計は日本時間（UTC+9）
- **依存**：API は最小限にする（ORM は使わず、素の SQL）
- **秘密情報**：`.env`、`*.tfstate`、API トークンはコミットしない。Terraform の秘密の値は sops（age）で暗号化してコミットする。`.env` の中身は読まない
- **個人情報**：メールアドレスなどをファイルに固定値で書かない

## 開発

- 開発はすべて devcontainer の中で行う。Cloudflare の API トークンは GitHub Secrets だけに置き、Cloudflare への反映（Terraform とデプロイ）は CI が行う
- `terragrunt apply` と `wrangler deploy` など外部に作用する操作は、実行前に確認を取る。`infra/` を変える PR では、PR に出た plan をユーザーに見せてからマージの了承を取る
- 画面の変更は、devcontainer のヘッドレス Chromium でスクリーンショットを撮って確かめる（スマホ幅と PC 幅、ライトとダーク。コマンドは `.devcontainer/Dockerfile` のコメント）
- Claude Code のプラグインは `.claude/settings.json` の `extraKnownMarketplaces` と `enabledPlugins` だけに書く。コンテナの起動時に `.devcontainer/setup-claude-plugins.sh` が入れる

## Git / PR

- 作業は feature ブランチで行い、main に直接 push しない。ブランチ名は `種別/内容`
- コミットメッセージと PR は英語。コミットは Conventional Commits で、本文には「なぜ」を書く。1 コミット 1 目的
- add はファイルを指定する。コミット前に `git status` と `git diff` を確認する
- PR の説明には、概要、変更内容、確認したこと、確認していない範囲を書く
- マージは squash。マージ自体は、CI の結果を報告したうえで、毎回ユーザーの了承を取る

## 応答

- ユーザーへの応答は日本語。結論を先に、簡潔に書く。選択肢は網羅せず、推奨を 1 つ示す
- 実行していないことを「完了」「確認済み」と書かない。失敗やスキップは出力とともに報告する
