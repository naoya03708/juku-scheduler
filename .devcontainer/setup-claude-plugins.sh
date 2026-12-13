#!/usr/bin/env bash
# Claude Code のプラグイン（自分のスキル集など）を、.claude/settings.json のとおりに入れる・最新にする。
# 何を使うかは .claude/settings.json の extraKnownMarketplaces と enabledPlugins だけに書く（ここには書かない）。
# 取得元が非公開の GitHub リポジトリでも、setup-git.sh が設定した gh の認証で取れる。
# 失敗してもコンテナの起動は止めない。
set -u
cd "$(dirname "$0")/.."

settings=.claude/settings.json
if ! gh auth status >/dev/null 2>&1; then
  echo "setup-claude-plugins: gh が未ログインなので飛ばしました。'gh auth login' のあと、このスクリプトを再実行してください。"
  exit 0
fi
if ! command -v claude >/dev/null 2>&1; then
  echo "setup-claude-plugins: claude が見つからないので飛ばしました。"
  exit 0
fi

known=$(claude plugin marketplace list --json 2>/dev/null | jq -r '.[].name')
jq -r '.extraKnownMarketplaces // {} | to_entries[] | "\(.key) \(.value.source.repo // .value.source.url)"' "$settings" |
  while read -r name source; do
    if grep -qx "$name" <<<"$known"; then
      claude plugin marketplace update "$name" || echo "setup-claude-plugins: ${name} を更新できませんでした"
    else
      claude plugin marketplace add "$source" --scope project || echo "setup-claude-plugins: ${name} を追加できませんでした"
    fi
  done

installed=$(claude plugin list --json 2>/dev/null | jq -r '.[] | select(.scope == "project") | .id')
jq -r '.enabledPlugins // {} | to_entries[] | select(.value == true) | .key' "$settings" |
  while read -r plugin; do
    if grep -qx "$plugin" <<<"$installed"; then
      claude plugin update "$plugin" --scope project || echo "setup-claude-plugins: ${plugin} を更新できませんでした"
    else
      claude plugin install "$plugin" --scope project || echo "setup-claude-plugins: ${plugin} を入れられませんでした"
    fi
  done
exit 0
