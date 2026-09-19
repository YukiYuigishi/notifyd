# PLAN.md

## Overview

`notifyd` は、AIエージェントやCIなどから通知を受け取り、Discordへ転送する小さな通知ゲートウェイ。

通知元はDiscord Webhook URLを直接保持せず、`notifyd` のHTTP APIだけを利用する。

```text
Codex / Claude Code / OpenCode / CI / scripts
                    |
                    | HTTPS + Bearer token
                    v
                 notifyd
                /      \
               /        \
              v          ^ HTTPS Interactions
       Discord Webhook   Discord App/Bot
              \          /
               v        ^
                 Discord
```

Cloudflare Workers上で動作させる。

---

## Goals

* 任意のホストからHTTPSで通知できる
* Discord Webhook URLを通知元へ配布しない
* APIキーによって通知権限を制限する
* AIエージェントから簡単に利用できる
* Discord固有の処理を通知元から隠蔽する
* DiscordのSlash Command・ボタン・モーダルから限定的なフィードバックを受け取る
* 小さく、statelessで、運用がほぼ不要なサービスにする

---

## Non-goals

初期バージョンでは以下を扱わない。

* Discordメッセージの読み取り
* タスク管理
* Agent orchestration
* 通知履歴の永続保存
* Web UI
* GitHub APIとの直接連携
* 汎用Webhook proxy
* 任意のDiscord payloadの転送

`notifyd` は通知だけを担当する。

---

# Technology

## Runtime

Cloudflare Workers。

## Language

TypeScript。

## Framework

Hono。

routing、middleware、HTTP responseなどを自前実装せず、Honoに任せる。

## Project scaffold

`create-hono` を使用する。

```bash
pnpm create hono@latest notifyd \
  --template cloudflare-workers \
  --pm pnpm \
  --install
```

生成された構成を基準にし、不要なものだけ削る。

## Package manager

pnpm。

lockfileは必ずcommitする。

```text
pnpm-lock.yaml
```

`packageManager`も`package.json`に固定する。

## Lint / Format

Biome。

```bash
pnpm lint
pnpm format
```

lintとformatを別のツールに分けない。

## Type checking

TypeScript compiler。

```bash
pnpm typecheck
```

Biomeとは別に`tsc --noEmit`を実行する。

## Test

Vitest。

Cloudflare Workers環境との統合にはCloudflare公式のVitest pluginを使用する。

DiscordへのHTTP requestはmockする。

実際のDiscord Webhookをunit testから呼ばない。

## Development / Deployment

Wrangler。

```bash
pnpm dev
pnpm run deploy
```

---

# API

## POST `/v1/notify`

通知を受け取りDiscordへ転送する。

### Authentication

```http
Authorization: Bearer <token>
```

Bearer token必須。

### Request

```json
{
  "status": "success",
  "project": "paper-translator",
  "title": "Issue #42 implementation completed",
  "summary": "PDFのページ順序処理を修正し、テストを追加した。",
  "url": "https://github.com/example/example/issues/42",
  "source": "codex"
}
```

---

## Request schema

### `status`

必須。

```text
success
needs_action
failure
info
```

### `project`

必須。

通知元のプロジェクト名。

例:

```text
notifyd
paper-translator
unikraft-otel
nsev
```

### `title`

必須。

通知内容を一行で表す。

### `summary`

任意。

短い説明。

ログ全文などを送る用途には使わない。

### `url`

任意。

詳細情報へのリンク。

HTTP / HTTPSのみ許可する。

### `source`

任意。

通知を発生させた主体。

例:

```text
codex
claude
opencode
github-actions
manual
```

---

# Discord output

Discord WebhookのEmbedを使用する。

例:

```text
✅ Issue #42 implementation completed

paper-translator

PDFのページ順序処理を修正し、
テストを追加した。

source: codex

View details
```

`status`ごとの表示:

```text
success       ✅
needs_action  🟡
failure       🔴
info          ℹ️
```

Discord向けpayloadは`notifyd`側で生成する。

クライアントからDiscord payloadを直接指定させない。

---

# Routes

初期バージョンでは以下だけ持つ。

```text
GET  /health
POST /v1/notify
POST /v1/discord/interactions
```

`/health`には認証を要求しない。

`/v1/*`には認証middlewareを適用する。

`/v1/discord/interactions`はDiscordの署名検証を使用するため、
通常のBearer token middlewareの対象外とする。

概念的には以下の形にする。

```ts
const app = new Hono()

app.get('/health', ...)

app.use('/v1/*', authMiddleware)

app.post('/v1/notify', ...)
```

---

# Security

## Secrets

Cloudflare Workers Secretsに保存する。

```text
API_TOKEN
DISCORD_WEBHOOK_URL
```

repositoryや`wrangler.jsonc`には書かない。

---

## Authentication

Bearer tokenを検証する。

初期バージョンでは単一tokenでよい。

複数クライアントごとのtoken管理は必要になってから追加する。

## Discord interactions

Discord App/Botからのフィードバックは、常時Gateway接続ではなくHTTP
Interactions Endpointで受け取る。

受信対象は初期段階では以下に限定する。

* Slash Command
* Message Component（ボタン、selectなど）
* Modal Submit

`X-Signature-Ed25519`と`X-Signature-Timestamp`をDiscord Applicationの
Public Keyで検証する。通常のチャンネルメッセージは読み取らない。

---

## Input validation

最低限以下を検証する。

* `Content-Type`
* JSON parse
* 必須フィールド
* `status`
* 各文字列の最大長
* URL
* request body size

予期しないfieldは原則無視するかrejectする。

挙動を統一する。

---

## Discord mentions

通知から意図せずmentionが飛ばないようにする。

以下を含む文字列でもmentionを発生させない。

```text
@everyone
@here
<@user>
<@&role>
```

Discord側の`allowed_mentions`を明示的に無効化する。

---

## Rate limiting

通知の暴走防止を目的としてrate limitを設ける。

主な対象:

* Agentのループ
* CI設定ミス
* hookの多重実行

DoS対策よりも誤動作対策を重視する。

---

# Error handling

HTTP statusは単純にする。

```text
204  Notification sent
400  Malformed request
401  Unauthorized
404  Not found
405  Method not allowed
413  Payload too large
422  Validation failed
429  Rate limited
502  Discord webhook failed
```

Discordへの送信に失敗した場合は成功扱いにしない。

---

# Retry policy

MVPではQueueやDurable Objectsを使わない。

Discordへの送信は同期的に行う。

Discord側の一時的な失敗に対する複雑なretryは実装しない。

必要性が確認できた段階でQueueを検討する。

---

# Project structure

`create-hono`で生成された構成を基準に、責務だけ分離する。

```text
.
├── src/
│   ├── index.ts
│   ├── routes/
│   │   └── notify.ts
│   ├── middleware/
│   │   └── auth.ts
│   ├── discord.ts
│   └── types.ts
├── test/
├── biome.json
├── package.json
├── pnpm-lock.yaml
├── tsconfig.json
├── vitest.config.ts
├── wrangler.jsonc
├── README.md
├── PLAN.md
└── AGENTS.md
```

ファイル分割は必要以上に増やさない。

---

# Scripts

最低限以下を用意する。

```json
{
  "scripts": {
    "dev": "wrangler dev",
    "deploy": "wrangler deploy",
    "lint": "biome check .",
    "format": "biome check --write .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest"
  }
}
```

必要であれば以下も追加する。

```text
check
```

`check`では、

```text
lint
typecheck
test
```

をまとめて実行する。

---

# Tests

## Routing

* `GET /health`
* `POST /v1/notify`
* 存在しないroute
* 不正method

## Authentication

* valid token
* missing token
* invalid token

## Validation

* valid request
* malformed JSON
* missing `status`
* invalid `status`
* missing `project`
* missing `title`
* oversized body
* oversized field
* invalid URL

## Discord

DiscordへのHTTP requestをmockする。

確認する内容:

* 正しいWebhook payloadが生成される
* statusごとの表示
* Embed内容
* `allowed_mentions`
* URLあり / なし
* summaryあり / なし
* Discord 2xx
* Discord 4xx
* Discord 5xx

---

# CI

最低限以下を実行する。

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
```

deployはtestとは分離する。

---

# Development principles

## Keep it small

`notifyd`は小さい通知サービスとして維持する。

機能追加によってタスク管理システムにしない。

## Keep it stateless

初期バージョンでは以下を使用しない。

```text
D1
KV
Durable Objects
R2
```

## Keep clients dumb

クライアント側では、

```text
HTTP POST
```

だけで通知できるようにする。

Discordの仕様をクライアントへ漏らさない。

## Keep the API narrow

任意のWebhook proxyにはしない。

入力可能な情報を`notifyd`側で制限する。

## Prefer boring code

過度な抽象化を避ける。

通知先がDiscordしかない段階でprovider abstractionなどは作らない。

必要になった段階で抽象化する。

---

# Implementation phases

## Phase 1: Scaffold

* `create-hono`
* pnpm
* Biome
* TypeScript
* Vitest
* Wrangler
* `/health`

## Phase 2: Notification

* `/v1/notify`
* Bearer authentication
* request validation
* Discord Webhook送信
* Embed生成
* error handling

この段階で実際のAgentから使えるようにする。

## Phase 3: Hardening

* field length制限
* body size制限
* mention無効化
* rate limiting
* Discord failure handling
* test追加

## Phase 4: Real-world integration

以下から実際に通知する。

```text
curl
Codex
Claude Code
OpenCode
GitHub Actions
```

実運用して通知量と内容を調整する。

---

# Future possibilities

必要性が出た場合だけ検討する。

* クライアントごとのAPI token
* token rotation
* 複数Discord Webhook
* projectごとのrouting
* Discord以外の通知先
* Cloudflare Queue
* retry
* 通知履歴
* request署名
* Cloudflare Access

MVPには含めない。

---

# Definition of Done

MVPは以下を満たした時点で完了とする。

1. `create-hono`ベースでCloudflare Workers上にdeployできる
2. `/health`が利用できる
3. `/v1/notify`からDiscordへ通知できる
4. API tokenなしでは通知できない
5. Discord Webhook URLがクライアントに露出しない
6. `success / needs_action / failure / info`を送れる
7. Discord mentionが意図せず発生しない
8. 不正requestを適切にrejectする
9. Discord送信失敗を検知できる
10. lint / typecheck / testがCIで通る
11. `curl`程度の単純なクライアントから利用できる
