# Terraform の state を置く R2 に入るための環境変数を、Cloudflare の API トークンから作る。
# R2 の S3 互換の鍵は、トークンの ID（アクセスキー）と、トークンの値の SHA-256（シークレット）。
# なので、秘密の値を別に増やさずに済む（トークンには R2 の権限が要る。README 参照）。
#
#   CI：  GITHUB_ENV に書き出す（CI を作る段階で追加）
#   手元：CI が使えないときだけ。cd infra && source backend-env.sh && terraform init
#
# 使う環境変数：CLOUDFLARE_API_TOKEN、TF_VAR_cloudflare_account_id

_js_backend_env() {
  if [ -z "${CLOUDFLARE_API_TOKEN:-}" ] || [ -z "${TF_VAR_cloudflare_account_id:-}" ]; then
    echo "backend-env.sh: CLOUDFLARE_API_TOKEN と TF_VAR_cloudflare_account_id が要ります" >&2
    return 1
  fi
  local token_id
  # Cloudflare の API が一時的に 5xx を返すことがあるので、少し待って再試行する
  token_id=$(curl -fsS --max-time 20 --retry 3 --retry-delay 5 --retry-all-errors \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
    https://api.cloudflare.com/client/v4/user/tokens/verify | jq -r '.result.id // empty') || return 1
  if [ -z "$token_id" ]; then
    echo "backend-env.sh: トークンの ID を取れませんでした" >&2
    return 1
  fi
  export AWS_ACCESS_KEY_ID="$token_id"
  AWS_SECRET_ACCESS_KEY=$(printf '%s' "$CLOUDFLARE_API_TOKEN" | sha256sum | cut -d' ' -f1)
  export AWS_SECRET_ACCESS_KEY
  # アカウント ID はリポジトリに書かないので、エンドポイントは backend ブロックでなくここで渡す
  export AWS_ENDPOINT_URL_S3="https://${TF_VAR_cloudflare_account_id}.r2.cloudflarestorage.com"
}
_js_backend_env
