`access_team_domain`（`<チーム>.cloudflareaccess.com`）、`allowed_emails`（Access で許可するメール） |# infra

Cloudflare の D1 と Access を、Terragrunt + Terraform で管理する。Worker のコード本体は wrangler でデプロイする（ここには含めない）。反映は CI（`.github/workflows/deploy.yml`）が行う。

## 構成

| パス | 内容 |
| --- | --- |
| `root.hcl` | backend（R2 の S3 互換）と provider、暗号化した設定の読み込み。全環境で共通。state のキーは環境のパスから作る |
| `modules/app/` | 1 環境ぶんのリソース（D1、Access のポリシーとアプリケーション）。合成チェック用のサービストークン |
| `live/dev/`、`live/prod/` | 環境ごとの設定（Worker の名前だけ）。`modules/app` を使う |
| `secrets.enc.yaml` | アカウント ID などを sops（age）で暗号化したもの |
| `backend-env.sh` | state の R2 に入るための環境変数を、API トークンから作る |

環境は Worker の名前で分ける（`juku-scheduler-dev`、`juku-scheduler-prod`。`apps/api/wrangler.jsonc` の `env` と揃える）。独自ドメインは使わず、`workers.dev` の URL を使う。

## ログイン（Access）

Access は、`secrets.enc.yaml` の `allowed_emails` に載せたメールだけを通す（試用の段階なので、Access の利用者をむやみに増やさない）。そのうえで、アプリが `users` の登録と有効・無効で使えるかを決める（未登録・無効は API が 403）。

人を足すときは、両方に足す。

1. `sops edit infra/secrets.enc.yaml` で `allowed_emails`（小文字のメールの配列）に足し、PR を出す。PR の plan で、Access のポリシーだけが変わることを確かめてからマージする（dev は main で、prod は手動の deploy で反映）
2. アプリの管理者の画面で、利用者として登録する

`allowed_emails` は dev と prod で共通。空や大文字が混ざると、plan が止まる。ログイン方法は、Zero Trust で有効にしたもの（今は Google）。

合成チェック（`.github/workflows/synthetic.yml`）は、Access のサービストークンで入る。トークンだけを通すポリシー（`non_identity`）を、人のポリシーとは別に付けている。値は state の output（`check_client_id`、`check_client_secret`）で、CI が読む。

## 秘密の値

公開リポジトリなので、次の値は平文で書かない。

| 置き場所 | 中身 |
| --- | --- |
| GitHub Secrets `CLOUDFLARE_API_TOKEN` | API トークン（権限は下記） |
| GitHub Secrets `SOPS_AGE_KEY` | `secrets.enc.yaml` を復号する age の秘密鍵 |
| `secrets.enc.yaml`（sops で暗号化してコミット） | `cloudflare_account_id`、`workers_subdomain`（`<これ>.workers.dev`）、`access_team_domain`（`<チーム>.cloudflareaccess.com`） |

- 手元での復号の鍵は `~/.config/sops/age/keys.txt`（devcontainer のボリュームに残る）。鍵は、パスワードマネージャーなど別の場所にも控えておく。失くすと、`secrets.enc.yaml` を作り直すことになる。
- 値を変えるときは `sops edit infra/secrets.enc.yaml`。暗号化の宛先（公開鍵）は、リポジトリ直下の `.sops.yaml`。
- 変数は `sensitive` で、plan の出力にも値は出ない。CI は、PR のコメントに出す前に、これらの値を伏せ字にする。

### API トークンの権限

Workers Scripts: Edit、D1: Edit、Access: Apps and Policies: Edit、Access: Service Tokens: Edit（合成チェック用）、Workers R2 Storage: Edit（state 用）。

使わない間は、トークンを消さずに値を Roll して、新しい値を控えずに閉じておく（設定を残したまま、誰も使えない状態にする）。使うときは、もう一度 Roll して `gh secret set CLOUDFLARE_API_TOKEN` で入れる（値を聞かれるので貼り付ける。シェルの履歴に残らない）。state の R2 の鍵はトークンの値から作るので（`backend-env.sh`）、Roll のあとに別の作業は要らない。

## 事前の手作業（1 回だけ）

- state を置く R2 のバケット `juku-scheduler-tfstate` を作る：`gh workflow run state-bucket.yml -f action=create`（Terraform の state の置き場なので、Terraform 自身では作らない。消すときは `action=delete`。state が空のときだけ消える）。
- 最初の管理者を D1 に入れる（利用者の登録は管理者しかできないため）。デプロイのあと、Cloudflare のダッシュボードの D1 のコンソールで、`apps/api/README.md` の INSERT 文を実行する。

## CI（`.github/workflows/deploy.yml`）

| きっかけ | すること |
| --- | --- |
| PR | dev と prod の `terragrunt plan` を、PR のコメントに出す |
| `main` への push | dev に `apply` → D1 のマイグレーション → Worker のデプロイ → Access がかかっているかの確認 |
| 手動（workflow_dispatch） | 選んだ環境（prod など）に、同じことをする |

`apply` は外部への反映なので、PR に出た plan を確かめてからマージする。prod の GitHub の環境（Environments）には、承認者を付けておく。

## 手元で使うとき

API トークンは GitHub Secrets だけに置くので、普段は CI に任せる。手元で確かめるのは、バックエンドなしの検証まで。

```sh
cd infra/live/dev
terragrunt init -backend=false
terragrunt validate
```

全環境をまとめて確認するときは、`infra/` で `terragrunt run --all validate`。

## 検証済み・未検証

- 検証済み: `terraform fmt`、`terragrunt hcl fmt --check`、tflint、`terragrunt init -backend=false` と `validate`（dev と prod）。CI の plan（PR）、main からの dev への apply とデプロイ、手動の prod への apply とデプロイ（2026-12）。
- 検証済み: サービストークンで Access を通る合成チェック（dev と prod、2026-12）。利用者が確かめた: 許可リストにないメールが Access で止まること。
- 未検証: Google アカウントのない人のログイン（One-time PIN は未設定）。
