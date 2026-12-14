variable "cloudflare_account_id" {
  description = "Cloudflare のアカウント ID（環境変数 TF_VAR_cloudflare_account_id で渡す）"
  type        = string
  sensitive   = true
}

variable "workers_subdomain" {
  description = "アカウントの workers.dev サブドメイン（<これ>.workers.dev の部分）。環境変数 TF_VAR_workers_subdomain で渡す"
  type        = string
  sensitive   = true
}

variable "worker_name" {
  description = "Worker の名前。apps/api/wrangler.jsonc の name と揃える（環境ごとに別の名前）"
  type        = string
}

variable "allowed_emails" {
  description = "Access でログインを許可するメールアドレス（管理者の初期メンバー）。環境変数 TF_VAR_allowed_emails に JSON の配列で渡す"
  type        = list(string)
  sensitive   = true
}

variable "d1_location_hint" {
  description = "D1 の配置の目安"
  type        = string
  default     = "apac"
}

variable "access_session_duration" {
  description = "Access のログインの有効期間"
  type        = string
  default     = "24h"
}
