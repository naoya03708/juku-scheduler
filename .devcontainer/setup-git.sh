#!/usr/bin/env bash
# gh のログイン情報から git の作者を設定する。メールは GitHub の noreply アドレスを
# ログイン中のアカウントから組み立てるので、リポジトリには個人情報を書かない。
set -u

git config --global --add safe.directory "$PWD"

if ! gh auth status >/dev/null 2>&1; then
  echo "gh が未ログインです。'gh auth login' のあと、このスクリプトを再実行してください。"
  exit 0
fi

gh auth setup-git

id=$(gh api user -q .id)
login=$(gh api user -q .login)
name=$(gh api user -q '.name // .login')
git config --global user.email "${id}+${login}@users.noreply.github.com"
git config --global user.name "$name"
