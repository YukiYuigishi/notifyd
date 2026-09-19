# Discord interaction feedback

## Goal

Discord App/BotからSlash Command・ボタン・モーダルによるフィードバックを受け取り、
notifyd側の通知フローへ安全に渡せるようにする。

常時Discord Gatewayへ接続せず、Cloudflare WorkerのHTTP Interactions Endpointを使用する。

## Scope

- Discord Interaction用HTTP endpoint
- Discord署名（Ed25519）検証
- Pingへの応答
- Slash Command、Message Component、Modal Submitの受信基盤
- guild / channel / userの許可リスト
- 通知とInteractionを結び付ける識別子
- Discordへの応答・元メッセージ更新
- Bot/Appの設定方法と必要権限のREADME記載

## Relevant files

- `PLAN.md`
- `src/index.ts`
- `src/routes/discord-interactions.ts`
- `src/discord.ts`
- `src/types.ts`
- `test/`
- `README.md`
- `wrangler.jsonc`

## Acceptance criteria

- `POST /v1/discord/interactions`がDiscordの署名を検証できる。
- 署名不正、古いtimestamp、不許可のguild / channel / userを拒否する。
- DiscordのPing Interactionへ正しく応答する。
- Slash Command、ボタン、モーダルのpayloadを型安全に処理できる。
- Interactionを通知の識別子と結び付けられる。
- 通常のBearer token認証とDiscord署名認証が混同されない。
- Discord App/BotのtokenやPublic Keyをログ・リポジトリへ出さない。
- 署名検証、許可リスト、各Interaction種別、失敗応答のテストがある。

## Verification

```text
pnpm lint
pnpm typecheck
pnpm test
pnpm exec wrangler deploy --dry-run
```

## Current state / blocker

- 方針決定済み。実装は未着手。
- 初期実装では通常のチャンネルメッセージを読み取らず、HTTP Interactionだけを扱う。
- 具体的なSlash Commandとボタンの業務処理は、Interaction受信基盤の後に追加する。
