# Reusable notifyd notification plugin

## Goal

notifydへ通知を送るための最小限の汎用Codex Skillを個人用Codex Pluginとして配布可能にする。

## Scope

- `/home/arial/plugins/notifyd-notify/`のPlugin作成
- `/home/arial/.agents/plugins/marketplace.json`への個人Marketplace登録
- Plugin内の`notifyd-notify` Skill作成
- `NOTIFYD_URL` / `NOTIFYD_API_TOKEN`を使った`curl`呼び出し
- デプロイ方法を汎用Skillから除外
- Secret値を出力・コミットしない制約

## Relevant files

- `/home/arial/plugins/notifyd-notify/`
- `/home/arial/.agents/plugins/marketplace.json`
- `src/routes/notify.ts`
- `README.md`

## Acceptance criteria

- Plugin manifestとSkillのfrontmatterが有効で、notifyd通知の送信時に発見可能である。
- `NOTIFYD_URL`と`NOTIFYD_API_TOKEN`から`curl`で通知できる。
- デプロイやCloudflare固有の設定を要求しない。
- Secret値をログへ出さず、Discord Webhook URLを送信しない。

## Verification

```text
python3 /home/arial/.codex/skills/.system/skill-creator/scripts/quick_validate.py /home/arial/.agents/skills/notifyd-notify
```

## Current state

- `/home/arial/plugins/notifyd-notify/`にPluginと同梱Skillを作成済み。
- 内容を通知送信と環境変数だけに縮約し、デプロイ手順を除外した。
- 旧単独Skillとの二重登録を避け、Pluginを個人Marketplaceへ登録・インストール済み。
- `python3 /home/arial/.codex/skills/.system/plugin-creator/scripts/validate_plugin.py /home/arial/plugins/notifyd-notify`とSkill validatorで検証済み。
