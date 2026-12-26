# ダイジェストで固定する。更新は Dependabot（.github/dependabot.yml）が PR で出す
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214

# ログイン状態を残す volume のマウント先を、node ユーザーの所有で作っておく。
# Docker は新しい volume にイメージ側ディレクトリの所有者を引き継ぐので、sudo なしで書き込める。
RUN mkdir -p /home/node/.config/gh /home/node/.config/.wrangler /home/node/.claude \
    && chown -R node:node /home/node

# Terraform の秘密の値（infra/secrets.enc.yaml）を暗号化・復号する sops と age。
# vim-tiny は sops の編集用エディタ（slim イメージにはエディタが無い。sops は vi を探して使う）。
# age は Debian のパッケージ。sops は公式リリースのバイナリをバージョンとチェックサムで固定する
# （Dependabot の対象外なので、更新は手動で SOPS_VERSION と両方の SHA256 を書き換える）。
ARG SOPS_VERSION=3.13.3
ARG SOPS_SHA256_AMD64=e5bec3346a873ae91d871550f3e698c1aad962aff462a080e40f25fde17fef6b
ARG SOPS_SHA256_ARM64=53b0abacd38ef1b12a66d6c100956691b9cefce018d91f81e73ddf7438b94d77
RUN apt-get update \
    && apt-get install -y --no-install-recommends age ca-certificates curl vim-tiny \
    && rm -rf /var/lib/apt/lists/* \
    && arch="$(dpkg --print-architecture)" \
    && case "$arch" in \
         amd64) sha="$SOPS_SHA256_AMD64" ;; \
         arm64) sha="$SOPS_SHA256_ARM64" ;; \
         *) echo "unsupported arch: $arch" >&2; exit 1 ;; \
       esac \
    && curl -fsSL -o /usr/local/bin/sops \
         "https://github.com/getsops/sops/releases/download/v${SOPS_VERSION}/sops-v${SOPS_VERSION}.linux.${arch}" \
    && echo "${sha}  /usr/local/bin/sops" | sha256sum -c - \
    && chmod +x /usr/local/bin/sops

# Terragrunt。sops と同じく、バージョンとチェックサムで固定する（更新は手動）。
# Terraform 本体は devcontainer.json の features で入れる（CI と同じバージョンに合わせる）。
ARG TERRAGRUNT_VERSION=1.2.4
ARG TERRAGRUNT_SHA256_AMD64=333353b0cf5de257062f8794028f6dafe3c321782776b3ae8462954afa740bf7
ARG TERRAGRUNT_SHA256_ARM64=4dcd248653a7570030e2c8ef9df81473ed0fb22854cc792a39710a43567d5539
RUN arch="$(dpkg --print-architecture)" \
    && case "$arch" in \
         amd64) sha="$TERRAGRUNT_SHA256_AMD64" ;; \
         arm64) sha="$TERRAGRUNT_SHA256_ARM64" ;; \
         *) echo "unsupported arch: $arch" >&2; exit 1 ;; \
       esac \
    && curl -fsSL -o /usr/local/bin/terragrunt \
         "https://github.com/gruntwork-io/terragrunt/releases/download/v${TERRAGRUNT_VERSION}/terragrunt_linux_${arch}" \
    && echo "${sha}  /usr/local/bin/terragrunt" | sha256sum -c - \
    && chmod +x /usr/local/bin/terragrunt

# uv（バックエンドの Python のパッケージ管理）。Python 本体は uv が入れる。
# バージョンとチェックサムで固定する（更新は手動）。
ARG UV_VERSION=0.13.14
ARG UV_SHA256_AMD64=7102a7a85acbd33cd847451ead0b1e955ce28029e17ddb6bcc2bbc35f8fa2595
ARG UV_SHA256_ARM64=491d65a789c851fd4c05d7bcd053086bcfd0c949f4bacf80dff267da2d2b16bc
RUN arch="$(dpkg --print-architecture)" \
    && case "$arch" in \
         amd64) tgt=x86_64; sha="$UV_SHA256_AMD64" ;; \
         arm64) tgt=aarch64; sha="$UV_SHA256_ARM64" ;; \
         *) echo "unsupported arch: $arch" >&2; exit 1 ;; \
       esac \
    && curl -fsSL -o /tmp/uv.tar.gz \
         "https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-${tgt}-unknown-linux-gnu.tar.gz" \
    && echo "${sha}  /tmp/uv.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/uv.tar.gz -C /usr/local/bin --strip-components=1 "uv-${tgt}-unknown-linux-gnu/uv" "uv-${tgt}-unknown-linux-gnu/uvx" \
    && rm /tmp/uv.tar.gz

# 画面の確認用のヘッドレスブラウザと日本語フォント（スクリーンショットを撮って見た目を確かめる）。
# 開発ツールだけで、アプリの依存には入れない。使い方：
#   chromium --headless --no-sandbox --hide-scrollbars --window-size=390,844 \
#     --screenshot=/tmp/shot.png http://localhost:5173/
# ダークモードは --force-dark-mode を足す。
RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*
