# PLAN.md

## Project

notifyd is a small, stateless Cloudflare Worker that forwards agent/CI notifications
to Discord. Clients use HTTPS and Bearer authentication; Discord credentials stay
on the Worker. TypeScript, Hono, pnpm, Biome, Vitest and Wrangler are the stack.

## Current state and priorities

- Webhook MVP and portable notification Plugin are implemented (001–003).
- Discord HTTP interactions (004) and Bot delivery / sender hardening (005) are
  implemented, reviewed and locally verified (73 Worker tests).
- Current decisions, verification and remaining work: [integration issue](issues/006-004-005-integration.md).
- Existing uncommitted edits in 004 and the untracked 005 issue are preserved
  separately from implementation commits.
- Production is running the corrected implementation from `ffe4946`; real JSON
  notification and attachment delivery plus API rejection checks passed. An
  initial failure was rolled back before fixing a Workers redirect-mode
  incompatibility. See [deployment issue](issues/007-production-deployment.md).
- Bot delivery and Interaction configuration are live. Real JSON, attachment
  and button delivery, Discord signed Ping validation and `/notifyd` registration
  passed. The user also confirmed acknowledgement, attachment/feedback modal and
  `/notifyd` behavior in Discord; deployment and live verification are complete:
  [Bot production activation](issues/008-bot-production-activation.md).
- [Notification skill refresh](issues/009-notification-skill-japanese-multiline.md)
  is complete: Japanese/multiline examples, current API guidance and local plugin
  reinstall verified. The installer refreshes existing installations.
- Updated skill is also installed and enabled on [dev1](issues/010-dev1-skill-installation.md);
  an authenticated notification from that host returned HTTP 204.

## API and delivery

- `GET /health`: public health check.
- `POST /v1/notify`: Bearer authentication, JSON or bounded multipart input,
  project restrictions and per-key rate limits; success is HTTP 204 with
  `X-Notification-ID`.
- `POST /v1/discord/interactions`: Ed25519 verification with a five-minute
  timestamp window, independent of Bearer authentication.
- Bot credentials and a channel ID take priority over the existing Webhook.
  Partial Bot configuration fails closed.
- Multiple sender keys use `API_KEYS_JSON`; `API_TOKEN` remains a migration
  fallback. The deprecated `DISCORD_API_KEY` aliases the Bot token only.
- Discord 429/5xx delivery retries are bounded to three attempts, with at most
  two seconds per wait and five seconds per network attempt. Longer Discord
  wait requests are not shortened. Other 4xx/network failures are not retried.
- Optional feedback buttons associate acknowledgments and modal comments with
  a notification ID and update the Discord message. All non-Ping interactions
  require explicit guild, channel and user allowlists.
- Setup, exact limits, request examples and operational caveats live in
  [README.md](README.md).

## Constraints

- No Gateway connection or normal-channel-message reading.
- No task management, agent orchestration, history storage or web UI.
- No D1, KV, Durable Objects, R2 or queues.
- Rate limiting is an isolate-local abuse guard, not a global quota.
- Mentions are disabled. Arbitrary Discord payloads are not accepted.
- Secrets are not committed or logged.
- Feedback is a Discord display update; it does not execute jobs or retain a
  durable approval record.
- Tests mock Discord. Deployment and live external messages are separate
  operational actions.

## Work and verification

Requirements and per-task details belong in `issues/`; actual changes are
recorded by Git. Do not use conversation history as project state.

```text
pnpm check
pnpm cf-typecheck
pnpm exec wrangler deploy --dry-run
```

CI runs these checks independently of deployment. Hono CLI request checks and
workflow validation are recorded in the active issue.
