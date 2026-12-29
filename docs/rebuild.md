# 片付けと、作り直しの手順

2026-12-28 に、常設の必要がなくなったので、Cloudflare 上の dev と prod を片付けた（データも消した）。コードとリポジトリは残してあり、この手順で作り直せる。

## 片付けたときの手順（記録）

1. GitHub で `synthetic` と `deploy` のワークフローを無効にする（`gh workflow disable`）。`deploy` が有効だと、main への push で dev が作り直される
2. `destroy` のワークフローを手動で実行する。まず `execute` を外して、消えるもの（`terragrunt plan -destroy`）を実行の概要で確かめ、そのあと `execute` を付けて実行する。dev、prod の順。prod は environment の承認を待つ
   - Worker を Cloudflare の API で消し（`wrangler delete` は KV の権限を求めるので使わない）、D1 と Access（アプリケーション、ポリシー 2 つ、サービストークン）を `terragrunt destroy` で消す。最後に、Worker が無いことを API で確かめる
   - D1 の `prevent_destroy` は、その実行の作業コピーでだけ外す（リポジトリでは守りを残す）
3. state のバケットを消す：`gh workflow run state-bucket.yml -f action=delete`（prod の承認を待つ。dev と prod の state が空のときだけ消える）
4. Cloudflare の API トークンの値を再発行（Roll）し、新しい値は控えずに閉じる。GitHub Secrets にある古い値は、その時点で使えなくなる。トークンの設定（名前と権限）は残るので、作り直すときに権限を設定し直さずに済む（バケットを消すのにもトークンが要るので、最後に）

残したもの：Cloudflare の API トークンの設定（値は Roll して誰も持っていない）、GitHub の Secrets（中の値は使えない）、environment、main の保護、`infra/secrets.enc.yaml`、age の鍵。

## 作り直す手順

| 順 | すること | 手で / CI | 補足 |
| --- | --- | --- | --- |
| 1 | Cloudflare の API トークンを使えるようにする | 手で | ダッシュボードの My Profile → API Tokens で、残してあるトークンを Roll し、表示された値を `gh secret set CLOUDFLARE_API_TOKEN` で入れる（値は画面に一度しか出ない。どこにも控えない）。トークンを消してしまっていたら作り直す。権限は `infra/README.md` の「API トークンの権限」 |
| 2 | state の R2 のバケットを作る | CLI（CI） | `gh workflow run state-bucket.yml -f action=create`。すでにあれば何もしない |
| 3 | Zero Trust とログイン方法を確かめる | 手で | 申し込み（チーム名、Free プラン）は手で。今のログイン方法は Google |
| 4 | age の鍵を、devcontainer の `~/.config/sops/age/keys.txt` に戻す | 手で | GitHub Secrets の `SOPS_AGE_KEY` と同じ鍵。控えから戻す |
| 5 | `infra/secrets.enc.yaml` を確かめる | 手で | `sops edit`。アカウント ID、サブドメイン、チーム名、`allowed_emails` |
| 6 | `deploy` を有効にする（`synthetic` はまだ） | CLI | `gh workflow enable deploy.yml` |
| 7 | dev を作る | CI | main への push か、`deploy` の手動実行（dev）。D1、Access、マイグレーション、Worker |
| 8 | dev の最初の管理者を入れる | 手で | D1 のコンソールで、README の INSERT 文。メールは `allowed_emails` と同じ綴り |
| 9 | prod を作る | CI | `deploy` を prod で手動実行して、承認する。そのあと 8 と同じく最初の管理者 |
| 10 | `synthetic` を有効にして、手動で 1 回実行する | CLI | `gh workflow enable synthetic.yml`。dev と prod で通ることを確かめる |

### CLI やコードにできるもの（次に作り直すときの候補）

手作業のうち、次の 2 つはコードにする価値が高い（間違えやすく、ログインとデータに直接関わる）。

- **最初の管理者**：`allowed_emails`（暗号化した設定）から CI が読み、`wrangler d1 execute --remote` で入れる。メールを Actions の入力に書くと、公開リポジトリのログに残るので、入力にはしない
- **One-time PIN のログイン方法**：Terraform（`cloudflare_zero_trust_access_identity_provider`）で足す。Google のログインは、Google 側の OAuth の設定だけが手で残る

ほかに、できるがそのままでよいもの：

- GitHub の environment（承認者、ブランチの制限）と main の保護：`gh api` か、Terraform の GitHub provider。一度決めれば変わらず、管理者の権限のトークンが要るので、手で十分
- GitHub Secrets：`gh secret set`（今回もこれで入れた）
- age の鍵：`age-keygen` で作る。控えを別の場所に残すのは、手で

手でしかできないもの：API トークンの作成と Roll、Zero Trust の申し込み、prod の承認（人が行うこと自体が目的）。

### 作り直したときに気をつけること

- サービストークン（合成チェック用）は 1 年で切れる。作り直すと、そこから 1 年
- 公開リポジトリで 60 日コミットがないと、GitHub が `synthetic` の schedule を止める
- Dependabot の PR は、main の保護で「最新に追いついていること」が要る。`gh pr update-branch <番号> --rebase` で追いつかせてからマージする
