# juku-scheduler

塾向けの授業の予約アプリ。管理者・先生・生徒が使う。先生と管理者が授業枠を作り、生徒が予約する（定員を超えたらキャンセル待ち）。Cloudflare（Workers、D1、Access）の無料枠で動かす。

試用の段階で、実際の運用はしていない。そのため、ログインできる人を Access の許可リストで絞っている（[ログインと利用者](#ログインと利用者)）。

要件は [`docs/requirements.md`](docs/requirements.md)、設計は [`docs/design.md`](docs/design.md)。

**2026-12-28 に、Cloudflare 上の dev と prod を片付けた**（常設の必要がないため。データも消した）。作り直す手順と、片付けた手順は [`docs/rebuild.md`](docs/rebuild.md)。

## 構成

```mermaid
flowchart LR
  user([ブラウザ]) --> access["Cloudflare Access<br>許可リストのメールだけ通す"]
  access --> worker["Worker（1 つ）<br>juku-scheduler-dev / -prod"]
  worker -- "/api/*" --> api["api<br>Python（FastAPI）"]
  worker -- "それ以外" --> web["web<br>静的ファイル（React の SPA）"]
  api --> d1[("D1<br>SQLite")]
```

- 画面と API は、1 つの Worker が同じホスト名で配る。`/api/*` だけが Python に渡り、それ以外は `apps/web` のビルド結果を返す。
- API は、Access が付けた JWT を検証し、メールで `users` を引いて、ロール（admin / teacher / student）で権限を決める。生徒と先生は、自分に関係するデータだけを見られる。
- 予約の定員と二重予約は、1 つの SQL 文の条件か D1 の `batch`（1 つのトランザクション）で判定する。テーブルの側でも、値の形（UTC の時刻、小文字のメールなど）を CHECK で守る。
- 時刻は UTC で保存し、画面で日本時間に直す。

| ディレクトリ | 中身 | 詳しく |
| --- | --- | --- |
| `apps/api/` | API（FastAPI on Python Workers）、D1 のマイグレーション、wrangler の設定 | [`apps/api/README.md`](apps/api/README.md) |
| `apps/web/` | 画面（React + TypeScript + Vite）。型は API の OpenAPI から生成 | [`apps/web/README.md`](apps/web/README.md) |
| `infra/` | Terragrunt + Terraform（D1、Access）。設定は sops で暗号化 | [`infra/README.md`](infra/README.md) |
| `.github/` | CI（検査）と、plan・apply・デプロイ | 下の「CI とデプロイ」 |
| `.devcontainer/` | 開発環境。ツールはすべてこの中 | |

## 開発

開発は devcontainer の中で行う。手元から Cloudflare には反映しない（API トークンは GitHub Secrets にだけある）。

```sh
# API（http://localhost:8787）
cd apps/api && uv run pywrangler dev
# 画面（http://localhost:5173。/api は 8787 に中継）
cd apps/web && npm install && npm run dev
```

ローカルでは、ログインの代わりに開発用のヘッダーで利用者を切り替える。手順と検査のコマンドは、それぞれの README にある。

## CI とデプロイ

| きっかけ | すること |
| --- | --- |
| PR | api・web・infra の検査、秘密情報と脆弱性の検査。dev と prod の `terragrunt plan` を PR のコメントに出す |
| main への push | dev に apply → D1 のマイグレーション → Worker のデプロイ → Access がかかっているかの確認 |
| 手動（Actions の deploy、`prod` を選ぶ） | prod に同じことをする。GitHub の environment `prod` で承認するまで止まる |
| 毎日 7:00（日本時間）。Actions の synthetic | dev と prod の合成チェック（下の「合成チェック」） |
| 手動（Actions の destroy） | 1 環境を片付ける（Worker、D1、Access）。既定は消えるものの一覧だけ（`docs/rebuild.md`） |
| 手動（Actions の state-bucket） | state の R2 のバケットを作る・消す（`docs/rebuild.md`） |

- `prod` には main（保護されたブランチ）からしかデプロイできない。
- `infra/` を変える PR では、PR に出た plan を確かめてからマージする。

## 運用

### ログインと利用者

使えるのは、次の **両方** に載っている人だけ。

1. **Access の許可リスト**：`infra/secrets.enc.yaml` の `allowed_emails`（dev と prod で共通）。`sops edit infra/secrets.enc.yaml` で直し、PR を出して plan を確かめてからマージする。prod には、手動の deploy で反映する
2. **アプリの `users`**：管理者の画面で登録する。登録しても、本人には何も届かない。URL は管理者から伝える

メールは小文字で書く。ログイン方法は、Zero Trust で有効にしたもの（今は Google）。

### 新しい環境の最初の管理者

`users` が空のうちは、誰も画面から登録できない。D1 のコンソール（ダッシュボード → D1 → 環境の DB → コンソール）で入れる。メールは `allowed_emails` にも入れておく。

```sql
INSERT INTO users (email, name, role) VALUES ('<メール（小文字）>', '<名前>', 'admin');
```

### 合成チェック

`.github/workflows/synthetic.yml` が、毎日 dev と prod を確かめる。手動でも実行できる。

1. ログインしていない要求が、Access のログインに回されること
2. Access のサービストークンで Access を通り、`/api/health/db` が 200 を返すこと（Worker、Python、D1 が応える）

失敗すると、GitHub がワークフローの失敗を知らせる。1 回目だけ失敗して試し直しで通ったときは、ジョブは成功のまま、注意（warning）が残る。Worker の起動の遅れを見るために残している。

- サービストークンは Terraform が作り（1 年で切れる）、合成チェックは state の output から値を読む。GitHub Secrets には置かない。トークンで入れても、API はメールのない JWT を 401 で弾くので、届くのは認証の要らない `/api/health` と `/api/health/db` だけ。
- トークンが切れたら、`infra/modules/app/main.tf` の `client_secret_version` を上げて作り直す。
- 公開リポジトリで 60 日間コミットがないと、GitHub が schedule を止める。止まったら、Actions の画面で有効にし直す。

### ログ

ダッシュボードの Workers & Pages → Worker（`juku-scheduler-dev` / `-prod`）→ Observability。`/api/*` の要求だけが記録される（静的ファイルは記録されない）。画面に「処理できませんでした」と出たら、その時刻のエラーの行を見る。

### 秘密の値と鍵

- GitHub Secrets には `CLOUDFLARE_API_TOKEN` と `SOPS_AGE_KEY` だけを置く。アカウント ID、サブドメイン、許可リストは `infra/secrets.enc.yaml`（sops で暗号化）。
- age の秘密鍵（devcontainer の `~/.config/sops/age/keys.txt`）は、別の場所にも控えておく。失くすと、暗号化した設定を作り直すことになる。

## 確かめた範囲と、確かめていない範囲

### 確かめた

- **テスト**：API は pytest（D1 の代わりに sqlite3。権限、ユーザー分離、予約の規則、テーブルの制約）。画面は vitest（各画面）。CI で毎回流す。
- **ローカルの本物の D1**（`pywrangler dev`、Pyodide）：マイグレーション、API の書き込みの流れ、JWT の検証（ローカルで作った鍵）。同時の要求で、定員・二重予約・繰り上げが崩れないこと（例：定員 3 の枠に 12 件同時に予約して、`booked` がちょうど 3 件）。
- **画面**：ヘッドレス Chromium で、スマホ幅と PC 幅、ライトとダーク。
- **dev と prod（Cloudflare）**：apply、マイグレーション、デプロイ。ログインしていない要求が Access に回されること。許可リストのメールで Access を通り、`users` に登録された人がログインできること（dev は管理者ともう 1 人、prod は管理者）。
- **本物の Access での細かい動き**（利用者が確かめた）：生徒・先生のロールで、Cloudflare 上で一通り操作できること。許可リストにないメールが Access で止まること。Access のログインが期限切れになったときの画面の動き。
- **合成チェック**：dev と prod で、サービストークンで Access を通り、`/api/health/db` が 200 を返すこと（毎日 7:00 に自動で確かめる）。

### 確かめていない

- **Cloudflare 上の D1 での同時実行**：同時の要求は、ローカルの D1（1 つのプロセス）でだけ試した。
- **原因のわからない失敗**：dev で、利用者の登録が 1 回だけ「処理できませんでした」で失敗し、時間を置くと通った（ログを入れる前）。その後は再現していない。原因はわからないままなので、また出たら Observability のログで追う（合成チェックも、Worker の起動の遅れを注意として残す）。
- **D1 のバックアップと復元**：手順を決めていない。
- **キャンセル期限の時刻**：サーバーの時計だけで比べている。
