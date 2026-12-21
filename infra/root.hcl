# ルートの設定。backend と provider は、ここに 1 回だけ書く。
# 各環境（live/dev、live/prod）は、これを include して、変数だけを渡す。

# state は Cloudflare R2（S3 互換）に置き、手元と CI で共有する。
# 鍵とエンドポイント（アカウント ID を含む）は、backend-env.sh が環境変数で渡す。
# バケットは Terraform では作れないので、手動で作っておく（README 参照）。
remote_state {
  backend = "s3"
  generate = {
    path      = "backend.tf"
    if_exists = "overwrite_terragrunt"
  }
  config = {
    bucket       = "juku-scheduler-tfstate"
    key          = "${path_relative_to_include()}/terraform.tfstate"
    region       = "auto"
    use_lockfile = true

    # R2 は AWS ではないので、AWS 固有の確認を飛ばす
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
    use_path_style              = true

    # バケットの作成・設定変更は Terragrunt にさせない
    skip_bucket_versioning             = true
    skip_bucket_ssencryption           = true
    skip_bucket_root_access            = true
    skip_bucket_enforced_tls           = true
    skip_bucket_public_access_blocking = true
    disable_bucket_update              = true
  }
}

# API トークンは環境変数 CLOUDFLARE_API_TOKEN から読む。
generate "provider" {
  path      = "provider.tf"
  if_exists = "overwrite_terragrunt"
  contents  = <<-EOF
    provider "cloudflare" {}
  EOF
}

# アカウント ID、workers.dev のサブドメイン、Access で許可するメールは、sops（age）で暗号化した secrets.enc.yaml に置く。
# 復号の鍵は、手元では ~/.config/sops/age/keys.txt、CI では GitHub Secrets の SOPS_AGE_KEY。
# 鍵が無いとき（CI の validate など）は空にして、環境変数 TF_VAR_* の値を使う。
locals {
  secrets = try(yamldecode(sops_decrypt_file("${get_parent_terragrunt_dir()}/secrets.enc.yaml")), {})
}

inputs = {
  for key in ["cloudflare_account_id", "workers_subdomain", "allowed_emails"] : key => local.secrets[key]
  if contains(keys(local.secrets), key)
}
