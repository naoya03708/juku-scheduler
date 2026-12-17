# 基本設計（初稿）

要件は [requirements.md](requirements.md)。ここでは、構成、データ、権限、予約の整合性、実装の順序を決める。

## 1. 構成

```
Browser ── Cloudflare Access（ログイン）
   │
   ├─ /*      → web   静的配信（Workers Static Assets）。TypeScript の SPA（Vite）
   └─ /api/*  → api   Python Worker（FastAPI）── D1
```

- 同一ホスト名で振り分ける（同一オリジン）。CORS と Cookie の跨ぎを避ける。
- api は FastAPI で、OpenAPI を自動生成する。web はその定義から型を生成して使う（契約の単一の定義元）。
- インフラ（D1、Worker のルート、Access）は Terragrunt + Terraform（`dev` / `prod`）。コードのデプロイは wrangler。

### 最初に確かめること（リスク）

Python Workers は Pyodide 上で動くため、使えるパッケージとバンドルサイズに制限がある。実装の最初に、「FastAPI + D1」の最小構成を作り、`wrangler dev` とデプロイで動くことを確認する。動かない場合は、バックエンドの言語を見直す。

## 2. 認証と権限

- ログインは Cloudflare Access（招待制）。api は、リクエストの `Cf-Access-Jwt-Assertion` を検証し、メールアドレスを取り出す。
- メールアドレスで `users` を引く。見つからない、または無効なユーザーは 403。
- ローカル開発は、`DEV_NO_AUTH` と `DEV_EMAIL` で認証を省く。本番の設定には入れない。
- 権限の判定は、FastAPI の依存関係（`require_role(...)`）に集約する。個別のエンドポイントで書かない。

| 操作 | 管理者 | 先生 | 生徒 |
|---|---|---|---|
| ユーザーの招待・無効化・ロール変更 | ○ | – | – |
| 科目の管理 | ○ | – | – |
| 教室の設定（キャンセル期限など） | ○ | – | – |
| 授業枠の作成・変更・中止 | 全部 | 自分の枠 | – |
| 授業枠の閲覧 | 全部 | 自分の枠 | 公開中の枠 |
| 予約の作成・キャンセル | 全部（代理） | – | 自分の予約 |
| 予約一覧（授業ごと） | 全部 | 自分の授業 | – |

他人のリソースへのアクセスは、存在の有無を漏らさないため、403 ではなく 404 を返す。

## 3. データモデル

時刻は UTC の固定長文字列（`YYYY-MM-DDTHH:MM:SSZ`）で保存し、表示と集計は日本時間（UTC+9）。

| テーブル | 主な列 | 備考 |
|---|---|---|
| `users` | `id`, `email`（UNIQUE）, `name`, `role`（admin / teacher / student）, `active` | 招待時に作る |
| `subjects` | `id`, `name`（UNIQUE）, `active` | 管理者が管理する |
| `teacher_subjects` | `teacher_id`, `subject_id` | 先生の担当科目 |
| `slots` | `id`, `teacher_id`, `subject_id`, `series_key`（NULL 可）, `starts_at`, `ends_at`, `capacity`, `status`（open / cancelled） | 授業枠の実体。毎週の繰り返しは、作成時に最大 12 週ぶんを枠として展開し、同じ `series_key` を付ける（繰り返しの定義そのものは持たない） |
| `bookings` | `id`, `slot_id`, `student_id`, `status`（booked / waitlisted / cancelled）, `created_at`, `cancelled_at` | 同じ枠・同じ生徒の有効な予約は 1 つ |
| `settings` | `key`, `value` | キャンセル期限（時間）など |

- すべての問い合わせは、ロールに応じて `teacher_id` / `student_id` で絞る。
- 主要な索引: `slots(teacher_id, starts_at)`、`slots(starts_at)`、`bookings(student_id, status)`、`bookings(slot_id, status)`。
- スキーマの変更は、`apps/api/migrations/` に新しい番号のファイルを追加する（既存は書き換えない）。

### 要件の未確定事項の提案

| 項目 | 提案 | 理由 |
|---|---|---|
| キャンセル期限の既定値 | 開始の 24 時間前（`settings` で変更可） | 先生が準備と補充をする時間を確保できる |
| 繰り返しの枠の変更 | 初版は、枠ごとの変更と中止だけ。「以降すべて」の一括変更は対象外 | 展開済みの枠で扱えば、ルールが単純になる |
| 科目の管理 | 管理者が追加・無効化できる（`subjects`） | 塾ごとに科目が違う |

繰り返しは、作成時に `repeat_weeks`（最大 12）ぶんの `slots` を作る。展開後は枠ごとに扱う。

## 4. 予約の整合性

D1 には、対話的なトランザクション（`BEGIN` から `COMMIT` までを複数の呼び出しにまたぐ）がない。そのため、次の 2 つで整合性を守る。

1. **1 つの SQL 文の中で条件を判定する**。例えば予約は、`INSERT ... SELECT ... WHERE` で、枠が `open`、定員に空きがある、同じ時間帯の自分の予約がない、の 3 条件を同時に満たすときだけ挿入する。挿入された行数が 0 なら、理由を別の問い合わせで調べてエラーにする（満席ならキャンセル待ちに回す）。
2. **複数の文は `batch` でまとめる**。D1 の `batch` は 1 つのトランザクションとして実行される。キャンセルと、キャンセル待ちの繰り上げは、`batch` で行う。

加えて、UNIQUE 制約と部分索引を最後の砦にする。例えば、`bookings(slot_id, student_id)` の有効な予約（`status != cancelled`）は一意にする。

| ルール | 守り方 |
|---|---|
| 定員を超えない | 挿入時の `WHERE`（有効な予約数 < `capacity`） |
| 生徒の二重予約（同じ時間帯） | 挿入時の `WHERE NOT EXISTS`（時間が重なる有効な予約） |
| 先生の重複（枠の作成時） | 挿入時の `WHERE NOT EXISTS`（時間が重なる `open` の枠）。繰り返しの枠は、1 つの `INSERT ... SELECT`（`json_each`）でまとめて入れ、1 つでも重なれば 1 つも入れない |
| キャンセル期限 | API で、開始時刻と現在時刻を比べる（管理者は免除） |
| キャンセル待ちの繰り上げ | キャンセルと同じ `batch` で、最も古い待ちを `booked` にする |
| キャンセル待ちの割り込み | 待ちがいる枠では、席が空いて見えても、新しい予約は待ちに入る（繰り上げが先） |
| 授業の中止 | 枠の中止と、その枠の予約の取り消しを、同じ `batch` で行う |
| 定員の変更 | 予約済みの人数を下回る変更は、更新と同じ文の中で拒否する。増やしたときは、増えた席の数だけ待ちを繰り上げる |

テストでは、定員 1 の枠に、2 人が同時に予約するケースを重点的に確かめる。

## 5. API（抜粋）

| メソッド | パス | 内容 | ロール |
|---|---|---|---|
| GET | `/api/me` | 自分の情報 | 全員 |
| GET / POST | `/api/users` | 一覧、招待 | 管理者 |
| PATCH | `/api/users/{id}` | ロール変更、無効化 | 管理者 |
| GET / POST | `/api/subjects` | 科目の一覧、追加 | 一覧は全員、追加は管理者 |
| GET | `/api/slots` | 授業枠の検索（期間、科目、先生） | 全員（見える範囲のみ） |
| POST | `/api/slots` | 授業枠の作成（繰り返しも） | 先生、管理者 |
| PATCH / DELETE | `/api/slots/{id}` | 変更（定員と科目だけ。時間の変更は、中止して作り直す）、中止 | 先生（自分）、管理者 |
| GET | `/api/slots/{id}/bookings` | 授業ごとの予約一覧 | 先生（自分）、管理者 |
| POST | `/api/bookings` | 予約 | 生徒、管理者 |
| GET | `/api/bookings` | 自分の予約（管理者は全部） | 生徒、管理者 |
| DELETE | `/api/bookings/{id}` | キャンセル | 生徒（自分）、管理者 |
| GET / PUT | `/api/settings` | 教室の設定 | 取得は全員、更新は管理者 |

一覧は、`limit` と `cursor` でページネーションする。エラーは、共通の形式（`code`、`message`）で返す。

## 6. 画面

- 共通: カレンダー（週・月）。ロールごとに、関係する授業だけを表示する。
- 生徒: 授業枠の検索、予約・キャンセル、自分の予約の一覧。
- 先生: 授業枠の作成・中止、授業ごとの生徒一覧。
- 管理者: ユーザーの招待・管理、科目、教室の設定、全授業の閲覧。
- スマホ幅と PC 幅、ライトとダークに対応する。

## 7. テストと品質

- api: pytest。D1 の代わりに sqlite3 を使うが、D1 との差（`batch` の挙動など）があるため、重要な整合性のテストは、`wrangler dev` の D1（ローカル）でも確かめる。
- 静的解析: ruff、型チェック（pyright）、web は ESLint と tsc。
- CI: api と web を別々に、test・build・deploy する。契約（生成した型）のずれも検査する。
- 秘密情報の検出（gitleaks）、依存の脆弱性（Trivy）、静的解析（Semgrep）、Dependabot。

## 8. 実装の順序

1. **土台の確認**: 「FastAPI + D1」の最小構成を、`wrangler dev` とデプロイで動かす（Python Workers のリスクの確認）。
2. **インフラ**: Terragrunt（`dev` / `prod`）。D1、Worker のルート、Access、state の置き場。
3. **CI**: lint、型、テスト、plan の PR コメント、main での apply とデプロイ、各種の検査。
4. **認証と権限**: Access の JWT の検証、`users`、`require_role`、ユーザー分離のテスト。
5. **授業枠**: 科目、枠の作成・変更・中止、繰り返しの展開、先生の重複の防止。
6. **予約**: 予約、キャンセル、キャンセル待ち、二重予約と定員のテスト。
7. **フロント**: ログイン後の画面、カレンダー、予約の操作。
8. **管理機能**: ユーザーの招待・管理、教室の設定。
9. **運用**: 本番の合成チェック、README（構成図、検証した範囲と未検証の範囲）。

各段階を、1 つ以上の PR で進める。実機への反映（`apply`、デプロイ）は、実行前に確認を取る。

## 9. 未検証・リスク

- Python Workers 上の FastAPI と D1 の動作（段階 1 で確かめる）。
- D1 の `batch` と条件付き挿入による、同時実行での整合性（段階 6 のテストで確かめる）。
- Access の JWT の検証を、Python Workers の制約の中で実装できること。
