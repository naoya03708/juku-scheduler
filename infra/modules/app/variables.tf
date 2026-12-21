variable "cloudflare_account_id" {
  description = "Cloudflare のアカウント ID（infra/secrets.enc.yaml から root.hcl が渡す）"
  type        = string
  sensitive   = true
}

variable "workers_subdomain" {
  description = "アカウントの workers.dev サブドメイン（<これ>.workers.dev の部分）。infra/secrets.enc.yaml から root.hcl が渡す"
  type        = string
  sensitive   = true
}

variable "worker_name" {
  description = "Worker の名前。apps/api/wrangler.jsonc の name と揃える（環境ごとに別の名前）"
  type        = string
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

variable "allowed_emails" {
  description = "Access でログインを許可するメールアドレス（小文字）。infra/secrets.enc.yaml から root.hcl が渡す"
  type        = list(string)
  sensitive   = true

  # 空だと誰も入れなくなる。アプリの users と同じく小文字にそろえる
  validation {
    condition     = length(var.allowed_emails) > 0 && alltrue([for e in var.allowed_emails : e == lower(e) && strcontains(e, "@")])
    error_message = "allowed_emails に、小文字のメールアドレスを 1 件以上入れてください（infra/secrets.enc.yaml）。"
  }
}
