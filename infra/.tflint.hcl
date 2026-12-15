# tflint の設定。Terraform 本体のルール（tflint に同梱）を "all" で使う。
# Cloudflare 用の公式ルールセットは無いので足さない。
plugin "terraform" {
  enabled = true
  preset  = "all"
}
