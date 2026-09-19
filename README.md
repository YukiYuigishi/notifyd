# notifyd

`notifyd`は、AIエージェントやCIから受け取った通知をDiscord Webhookへ転送するCloudflare Workerです。通知元はDiscord Webhook URLを持たず、`notifyd`のAPIだけを利用します。

## Development

```sh
pnpm install
pnpm check
pnpm dev
```

ローカル開発では、リポジトリにcommitしない`.dev.vars`を作成します。

```text
API_TOKEN=local-development-token
DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/...
```

## API

### `GET /health`

認証不要のヘルスチェックです。

```json
{"status":"ok"}
```

### `POST /v1/notify`

`Authorization: Bearer <API_TOKEN>`を指定して通知します。Content-Typeは`application/json`が必要です。

```sh
curl -X POST https://notifyd.example.com/v1/notify \
  -H 'Authorization: Bearer YOUR_API_TOKEN' \
  -H 'Content-Type: application/json' \
  -d '{
    "status": "success",
    "project": "paper-translator",
    "title": "Issue #42 implementation completed",
    "summary": "PDFのページ順序処理を修正し、テストを追加した。",
    "url": "https://github.com/example/example/issues/42",
    "source": "codex"
  }'
```

成功時は`204 No Content`を返します。`status`には`success`、`needs_action`、`failure`、`info`を指定できます。`summary`、`url`、`source`は任意です。URLはHTTPまたはHTTPSのみ許可します。

入力はnotifyd側でDiscord Embedへ変換され、Discordのmentionは無効化されます。

## Secrets

SecretsはWranglerまたはCloudflare Dashboardで登録します。値を`wrangler.jsonc`やリポジトリへ保存しないでください。

```sh
pnpm exec wrangler secret put API_TOKEN
pnpm exec wrangler secret put DISCORD_WEBHOOK_URL
```

## Deploy

```sh
pnpm run deploy
```

設定変更後にCloudflare Workersの型を更新する場合:

```sh
pnpm cf-typegen
```

## Codex Plugin

別のマシンでこのリポジトリをcloneした後、Codex CLIからnotifyd通知Skillをインストールできます。

```sh
./scripts/install-notifyd-skill.sh
```

通知を送る側の環境変数を、Codexを起動するシェルで設定します。

```sh
export NOTIFYD_URL=https://notifyd.yuigishi.workers.dev
export NOTIFYD_API_TOKEN=YOUR_API_TOKEN
```

`NOTIFYD_API_TOKEN`はリポジトリやPluginへ保存しないでください。インストール後は新しいCodexスレッドを開始するとSkillが確実に読み込まれます。
