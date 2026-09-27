# notifyd

`notifyd`は、AIエージェントやCIから受け取った通知をDiscordの指定チャンネルへ転送するCloudflare Workerです。Bot送信と既存のWebhook送信に対応し、通知元は`notifyd`のAPIだけを利用します。Discordのボタン・モーダルから簡単なフィードバックも受け付けます。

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
    "title": "Issue #42 の実装が完了しました",
    "summary": "PDFのページ順序処理を修正しました。\n\n確認結果:\n- 回帰テスト: 成功\n- ページ順序: 正常",
    "url": "https://github.com/example/example/issues/42",
    "source": "codex"
  }'
```

成功時は`204 No Content`を返します。`status`には`success`、`needs_action`、`failure`、`info`を指定できます。`summary`、`url`、`source`は任意です。URLはHTTPまたはHTTPSのみ許可します。

入力はnotifyd側でDiscord Embedへ変換され、Discordのmentionは無効化されます。

`summary`内の`\n`は改行、`\n\n`は空行として扱われ、箇条書きにも使えます。`\\n`では文字としての「\n」になるので二重エスケープしないでください。動的な本文は`JSON.stringify`や`jq --arg`でJSON化すると、改行・引用符・バックスラッシュを安全に扱えます。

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

型生成と`pnpm cf-typecheck`は空の`.env.types`を使い、ローカルの`.env`や`.dev.vars`の有無によって生成結果が変わらないようにしています。Secretは選択する送信方式によって必須条件が変わるため、アプリで検証します。

## Codex Plugin

別のマシンでこのリポジトリをcloneした後、Codex CLIからnotifyd通知Skillをインストールできます。

```sh
./scripts/install-notifyd-skill.sh
```

導入済みの場合も、更新したリポジトリで同じスクリプトを再実行すると配布バージョンを取り込みます。新しいスレッドで更新後のスキルを利用してください。[通知スキル](plugins/notifyd-notify/skills/notifyd-notify/SKILL.md)には、日本語・改行・添付・確認ボタンの送信例と使い分けを記載しています。

通知を送る側の環境変数を、Codexを起動するシェルで設定します。

```sh
export NOTIFYD_URL=https://notifyd.yuigishi.workers.dev
export NOTIFYD_API_TOKEN=YOUR_API_TOKEN
```

`NOTIFYD_API_TOKEN`はリポジトリやPluginへ保存しないでください。インストール後は新しいCodexスレッドを開始するとSkillが確実に読み込まれます。

## Bot送信とAPIキー

Bot送信ではWorkerに`DISCORD_BOT_TOKEN`と`DISCORD_CHANNEL_ID`を設定します。Botには対象チャンネルのView Channel、Send Messages、Embed Links、添付を使う場合はAttach Files権限を付与してください。通常のメッセージを読み取らないため、Gateway接続やMessage Content intentは不要です。

```sh
pnpm exec wrangler secret put DISCORD_BOT_TOKEN
pnpm exec wrangler secret put DISCORD_CHANNEL_ID
```

Bot設定がある場合はWebhookより優先します。tokenかchannelの片方だけの場合は`500 server_misconfigured`です。両方とも設定しない場合は従来の`DISCORD_WEBHOOK_URL`を使用します。既存の`DISCORD_API_KEY`はBot tokenの移行用aliasとして受け付けますが、新規設定には使わず`DISCORD_BOT_TOKEN`へ移行してください。`.env`の値が本番Workerへ自動で登録されることはありません。ローカルでは`.dev.vars`、本番ではWorkers Secretsを使用します。

複数の通知元には、Secret `API_KEYS_JSON`を設定します。次の配列形式で、labelとtokenはそれぞれ重複できません。

```json
[
  {
    "label": "ci",
    "token": "REPLACE_WITH_GENERATED_TOKEN",
    "enabled": true,
    "projects": ["notifyd"],
    "rateLimit": 30
  }
]
```

`enabled`の既定値はtrue、`rateLimit`は1分間の回数（既定30、範囲1–1000）です。`projects`を省略すると全projectを許可し、空配列では全て拒否します。labelは英数字・`_`・`-`の1–64文字です。不正な設定は`500`、認証失敗は`401`、project制限違反は`403`となります。

既存の`API_TOKEN`も引き続き受け付けます。同じtokenが`API_KEYS_JSON`にある場合はそちらのenabled・project・rate limit設定が優先されます。移行が済んだら旧Secretを削除してください。rate limitはIPではなくキー単位で、Worker isolateごとのメモリに保持します。分散環境全体での厳密な割当量ではありません。

32バイトのランダムtokenを含む設定を生成する例です。引数はlabelと許可projectです。projectを省略すると制限しません。出力先には新しいファイル名を指定します。

```sh
(umask 077; set -C; node scripts/generate-api-key.mjs ci notifyd > /tmp/notifyd-ci-keys.json)
pnpm exec wrangler secret put API_KEYS_JSON < /tmp/notifyd-ci-keys.json
```

生成結果は秘密情報です。既存キーを追加・更新するときは配列全体を編集してから登録してください。生成したtokenを通知元の`NOTIFYD_API_TOKEN`へ設定します。

## 添付とメタデータ

JSON形式の通知に加えて、`multipart/form-data`を受け付けます。`payload`はJSON文字列を1個、`files`は添付ファイルごとに繰り返します。JSONフィールドにDiscordのpayloadを直接指定することはできません。

```sh
curl --fail-with-body "$NOTIFYD_URL/v1/notify" \
  -H "Authorization: Bearer $NOTIFYD_API_TOKEN" \
  -F 'payload={"status":"success","project":"notifyd","title":"ビルドが完了しました","summary":"ビルドとテストが成功しました。\n詳細は添付をご確認ください。","source":"github-actions","metadata":{"environment":"production","workflow":"build","run_id":"12345","commit":"abc123"}}' \
  -F 'files=@report.txt;type=text/plain'
```

添付は最大3個、1個5 MiB、合計10 MiB、multipart body全体は11 MiBまでです。JSONは単体・multipart内とも16 KiBまでです。ファイル名は1–100文字で、パス区切りや制御文字を許可しません。超過は`413`（個数超過は`422`）です。`metadata`は`environment`、`workflow`、`run_id`、`commit`のみ受け付け、各100文字までです。

成功応答は従来どおり`204`で、`X-Notification-ID`ヘッダーに生成したIDを返します。EmbedにはID、受付時刻、認証済みキーのlabel、任意のsourceとmetadataを表示します。`source`と入力metadataは通知元の自己申告値です。

Discordの429/5xxのみ最大3回試行します。各通信のtimeoutは5秒、再試行待ちは最大2秒で、Discord指定の待ち時間がそれより長ければ短縮せず`502`を返します。その他の4xx・通信失敗は再試行しません。Bot送信の再試行には同じnonceを使用します。Webhook再試行や、呼び出し元による新しいHTTP requestの再送では重複する可能性があります。失敗時に通知が届いていないことを保証するものではありません。

## Discordからのフィードバック

Interactions Endpoint URLを`https://YOUR_WORKER/v1/discord/interactions`に設定します。このendpointはBearer認証とは独立し、DiscordのEd25519署名とtimestamp（前後5分以内）を検証します。受信bodyは64 KiBまでです。

WorkerにはApplicationのPublic Keyと、カンマ区切りの許可IDを設定してください。実ユーザーによる操作にはguild・channel・userの3つ全ての許可リストが必要です。空欄・不正設定では拒否し、DMも拒否します。Discordによる署名済みPingはPublic Keyのみで検証できます。

```sh
pnpm exec wrangler secret put DISCORD_PUBLIC_KEY
pnpm exec wrangler secret put DISCORD_ALLOWED_GUILD_IDS
pnpm exec wrangler secret put DISCORD_ALLOWED_CHANNEL_IDS
pnpm exec wrangler secret put DISCORD_ALLOWED_USER_IDS
```

Botと同じApplicationのPublic Keyを使用し、OAuth2の`bot`と`applications.commands`スコープでサーバーへ導入します。既定のSlash Commandは`/notifyd`で、接続確認の応答を本人だけに返します。任意の文字列option `notification_id`も受け付けます。commandはDiscordに別途登録する必要があります。既存commands全体を置き換えずに登録する例:

```sh
curl --fail-with-body -X POST \
  "https://discord.com/api/v10/applications/$DISCORD_APPLICATION_ID/guilds/$DISCORD_GUILD_ID/commands" \
  -H "Authorization: Bot $DISCORD_BOT_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"notifyd","description":"Check notifyd connectivity","type":1,"options":[{"name":"notification_id","description":"Notification ID","type":3,"required":false}]}'
```

Bot通知のJSONに`"feedback": true`を追加すると「確認」「フィードバック」ボタンを付けます。「確認」は元メッセージを更新し、「フィードバック」は入力モーダルを開きます。送信したコメントは元メッセージに表示され、mentionは無効です。既存Webhookではこのオプションを`422`で拒否します。

ボタンとモーダルは`notifyd:ack:<id>`、`notifyd:feedback:<id>`、`notifyd:submit:<id>`で通知に関連付けます。IDには英数字・`_`・`-`の1–64文字を使用します。この段階ではDiscord上の表示を更新するだけで、agentへの処理依頼、履歴保存、承認ワークフローは行いません。timestamp検証は古い署名を拒否しますが、期間内の同一requestを永続的に重複排除する機構はありません。

## GitHub Actionsからの利用

呼び出し側リポジトリのVariablesへ`NOTIFYD_URL`、Secretsへ`NOTIFYD_API_TOKEN`を登録し、必要なjobの最後に追加します。失敗を通知しても元のjobを成功扱いにはしません。

```yaml
- name: Notify
  if: always()
  env:
    NOTIFYD_URL: ${{ vars.NOTIFYD_URL }}
    NOTIFYD_API_TOKEN: ${{ secrets.NOTIFYD_API_TOKEN }}
    JOB_STATUS: ${{ job.status }}
    RUN_URL: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}
  run: |
    case "$JOB_STATUS" in
      success) status=success ;;
      cancelled) status=info ;;
      *) status=failure ;;
    esac
    jq -n --arg status "$status" --arg url "$RUN_URL" \
      '{status:$status,project:"notifyd",title:"CI completed",url:$url,source:"github-actions"}' |
      curl --fail-with-body "$NOTIFYD_URL/v1/notify" \
        -H "Authorization: Bearer $NOTIFYD_API_TOKEN" \
        -H 'Content-Type: application/json' --data-binary @-
```

このリポジトリのCIはlint・型チェック・Worker上のmockテスト・Wrangler型整合性・デプロイdry-runを実行します。本番へのデプロイ、Bot導入、Secrets登録、Slash Command登録は自動では行いません。

Discord仕様の参照: [Create Message](https://docs.discord.com/developers/resources/message#create-message)、[Rate Limits](https://docs.discord.com/developers/topics/rate-limits)、[Receiving and Responding to Interactions](https://docs.discord.com/developers/interactions/receiving-and-responding)。
