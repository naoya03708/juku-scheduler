output "d1_database_id" {
  description = "D1 の ID。デプロイ時に apps/api/wrangler.jsonc の database_id へ差し込む"
  value       = cloudflare_d1_database.main.id
}

output "access_aud" {
  description = "Access の AUD タグ。API の JWT 検証で使う"
  value       = cloudflare_zero_trust_access_application.app.aud
  sensitive   = true
}

output "app_url" {
  description = "アプリの URL（サブドメインを含むので sensitive）"
  value       = "https://${local.app_domain}"
  sensitive   = true
}

output "check_client_id" {
  description = "合成チェックのサービストークンの ID（CF-Access-Client-Id）。合成チェックの CI が state から読む"
  value       = cloudflare_zero_trust_access_service_token.check.client_id
  sensitive   = true
}

output "check_client_secret" {
  description = "合成チェックのサービストークンの秘密（CF-Access-Client-Secret）。合成チェックの CI が state から読む"
  value       = cloudflare_zero_trust_access_service_token.check.client_secret
  sensitive   = true
}
