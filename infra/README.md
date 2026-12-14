# infra

Cloudflare の D1 と Access を、Terragrunt + Terraform で管理する。Worker のコード本体は wrangler でデプロイする（ここには含めない）。

## 構成

| パス | 内容 |
| --- | --- |
| `root.hcl` | backend（R2 の S3 互換）と provider。全環境で共通。state のキーは環境のパスから作る |
| `modules/app/` | 1 環境ぶんのリソース（D1、Access のポリシーとアプリケーション） |
| `live/dev/`、`live/prod/` | 環境ごとの設定（Worker の名前だけ）。`modules/app` を使う |
| `backend-env.sh` | state の R2 に入るための環境変数を、API トークンから作る |

環境は Worker の名前で分ける（`juku-scheduler-dev`、`juku-scheduler-prod`）。独自ドメインは使わず、`workers.dev` の URL を使う。

## リポジトリに書かない値

公開リポジトリなので、次の値はファイルに書かず、環境変数で渡す（CI では GitHub Secrets）。

| 環境変数 | 中身 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | API トークン（権限は下記） |
| `TF_VAR_cloudflare_account_id` | アカウント ID |
| `TF_VAR_workers_subdomain` | `workers.dev` のサブドメイン |
| `TF_VAR_allowed_emails` | Access でログインを許可するメール（JSON の配列。例: `["a@example.com"]`） |

これらの変数は `sensitive` で、plan の出力にも値は出ない。`app_url` などサブドメインを含む出力も `sensitive`。

### API トークンの権限

Workers Scripts: Edit、D1: Edit、Access: Apps and Policies: Edit、Workers R2 Storage: Edit（state 用）。

## 事前の手作業（1 回だけ）

state を置く R2 のバケット `juku-scheduler-tfstate` を、Cloudflare のダッシュボードで作る。Terraform の state の置き場なので、Terraform 自身では作れない。

## 使い方

```sh
cd infra/live/dev
source ../../backend-env.sh   # R2 の鍵を環境変数に入れる
terragrunt init
terragrunt plan
terragrunt apply              # 実行前に plan の結果を確認する
```

全環境をまとめて確認するときは、`infra/` で `terragrunt run --all plan`。

`apply` は外部への反映なので、実行前に plan を確認する。CI ができたら、PR で plan をコメントに出し、`main` で apply する。

## 検証済み・未検証

- 検証済み: `terraform fmt`、`terragrunt hcl fmt --check`、`terragrunt init -backend=false` と `validate`（dev と prod）。
- 未検証: R2 の backend への接続、`plan` と `apply`（トークンと R2 のバケットが必要）。Access のログイン方法（ワンタイム PIN など）が、アカウントで有効になっているか。
