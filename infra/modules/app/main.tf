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

# ログインを許可するメール。初期メンバー（管理者）だけを入れる。
# 生徒・先生の追加の仕組みは、認証と権限の段階で決める。
resource "cloudflare_zero_trust_access_policy" "members" {
  account_id = var.cloudflare_account_id
  name       = "${var.worker_name} members"
  decision   = "allow"

  include = [
    for email in var.allowed_emails : {
      email = { email = email }
    }
  ]

  lifecycle {
    precondition {
      condition     = length(var.allowed_emails) > 0
      error_message = "allowed_emails を 1 件以上指定してください。"
    }
  }
}

# Worker の workers.dev の URL 全体を Access で保護する。
# ログイン方法は、アカウントで有効なもの（ワンタイム PIN など）を使う。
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
    }
  ]
}
