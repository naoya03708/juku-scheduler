locals {
  app_domain = "${var.worker_name}.${var.workers_subdomain}.workers.dev"
}

# 授業枠と予約を保存する。スキーマは apps/api/migrations/ を wrangler で適用する。
resource "cloudflare_d1_database" "main" {
  account_id            = var.cloudflare_account_id
  name                  = var.worker_name
  primary_location_hint = var.d1_location_hint

  # 明示しないと、state の read_replication が空になり、plan のたびに差分が出る（provider v5）。
  # 既定と同じ disabled を書いておく。
  read_replication = {
    mode = "disabled"
  }

  # データが消えると戻せないので、Terraform からの削除は止めておく。
  # primary_location_hint は作成時だけの値で、import すると state に入らないので無視する。
  lifecycle {
    prevent_destroy = true
    ignore_changes  = [primary_location_hint]
  }
}

# Access は、allowed_emails に載せたメールだけを通す（試用の段階なので、Access の利用者をむやみに増やさない）。
# 使えるかどうかは、さらにアプリが users の登録と有効・無効で決める（未登録・無効は API が 403）。
# 人を足すときは、infra/secrets.enc.yaml の allowed_emails と、アプリの users の両方に足す。
resource "cloudflare_zero_trust_access_policy" "members" {
  account_id = var.cloudflare_account_id
  name       = "${var.worker_name} members"
  decision   = "allow"

  include = [
    for email in var.allowed_emails : {
      email = { email = email }
    }
  ]
}

# 合成チェック（.github/workflows/synthetic.yml）用のサービストークン。人ではなく、CI が Access を通るための鍵。
# 通ったあとも、API はメールのない JWT を 401 で弾くので、届くのは認証の要らない /api/health と /api/health/db だけ。
# 1 年で切れる。切れたら合成チェックが失敗するので、client_secret_version を上げて作り直す。
resource "cloudflare_zero_trust_access_service_token" "check" {
  account_id = var.cloudflare_account_id
  name       = "${var.worker_name} synthetic check"
  duration   = "8760h"
}

resource "cloudflare_zero_trust_access_policy" "check" {
  account_id = var.cloudflare_account_id
  name       = "${var.worker_name} synthetic check"
  decision   = "non_identity"

  include = [
    { service_token = { token_id = cloudflare_zero_trust_access_service_token.check.id } },
  ]
}

# Worker の workers.dev の URL 全体を Access で保護する。
# ログイン方法は、アカウントで有効なもの（Google など）を使う。
# preview_urls は wrangler 側で無効にする（Access の保護から漏れるため）。
resource "cloudflare_zero_trust_access_application" "app" {
  account_id       = var.cloudflare_account_id
  name             = var.worker_name
  type             = "self_hosted"
  domain           = local.app_domain
  session_duration = var.access_session_duration

  policies = [
    {
      id         = cloudflare_zero_trust_access_policy.members.id
      precedence = 1
    },
    {
      id         = cloudflare_zero_trust_access_policy.check.id
      precedence = 2
    }
  ]
}
