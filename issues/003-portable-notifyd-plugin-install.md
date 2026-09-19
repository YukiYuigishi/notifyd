# Portable notifyd Plugin installation

## Goal

このリポジトリをcloneした別マシンで、インストールスクリプト1本から`notifyd-notify` PluginをCodexへ導入できるようにする。

## Scope

- リポジトリ内への個人配布用Plugin本体の配置
- リポジトリMarketplace定義の追加
- CodexのMarketplace登録とPlugin installを行う冪等なインストールスクリプト
- `NOTIFYD_URL` / `NOTIFYD_API_TOKEN`を使う通知Skillの同梱
- READMEへの別マシン向け導入手順
- リポジトリ内の誤った`pnpm deploy`表記を`pnpm run deploy`へ修正

## Relevant files

- `plugins/notifyd-notify/`
- `.agents/plugins/marketplace.json`
- `scripts/install-notifyd-skill.sh`
- `README.md`

## Acceptance criteria

- clone後にインストールスクリプトを実行すれば、リポジトリ内MarketplaceがCodexへ登録される。
- `notifyd-notify` Pluginがインストール・有効化される。
- スクリプトを複数回実行しても不要な重複登録・失敗にならない。
- Secret値をリポジトリやMarketplace定義へ含めない。
- PluginとSkillのvalidator、およびshell syntax checkが成功する。

## Verification

```text
python3 /home/arial/.codex/skills/.system/plugin-creator/scripts/validate_plugin.py plugins/notifyd-notify
python3 /home/arial/.codex/skills/.system/skill-creator/scripts/quick_validate.py plugins/notifyd-notify/skills/notifyd-notify
bash -n scripts/install-notifyd-skill.sh
./scripts/install-notifyd-skill.sh
```

## Current state / blocker

- `plugins/notifyd-notify/`にPlugin本体と通知Skillを配置済み。
- `.agents/plugins/marketplace.json`に`notifyd` Marketplaceを追加済み。
- `scripts/install-notifyd-skill.sh`を追加し、Marketplace登録とPlugin installを冪等化済み。
- READMEとPLANのデプロイ表記を`pnpm run deploy`へ修正済み。
- 現在のマシンで初回実行・二回目実行を確認済み。二回目は既存インストールを検出して重複登録しない。
- Plugin/Skill validationとshell syntax checkは成功。
