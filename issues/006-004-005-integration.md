# Implement Discord interactions and channel delivery

## Goal

Implement issues 004 and 005 together, retaining the existing Webhook API.
The pre-existing uncommitted changes in those issue files are preserved separately.

## Scope

- Bot channel delivery, per-key authentication/project limits/rate limits, attachments, bounded retry, metadata and notification IDs.
- Signed Discord HTTP interactions, strict guild/channel/user allowlists, a small acknowledgment/feedback flow.
- Documentation, key generation, CI, tests and integration review.

## Relevant files

- `src/`, `test/`, `scripts/`, `.github/workflows/`, `README.md`, `PLAN.md`
- Requirements: `issues/004-discord-interactions.md`, `issues/005-channel-bot-delivery.md`

## Acceptance criteria

- Both referenced issues' acceptance criteria pass with mocked Discord requests.
- Existing JSON/Webhook requests remain supported with HTTP 204 on success.
- No credentials or raw Discord errors/payloads are logged.
- New security boundaries and failure cases are tested.

## Decisions

- Bot delivery wins when configured; partial Bot configuration fails closed. `DISCORD_API_KEY` is a migration alias only.
- `API_KEYS_JSON` is an array of `{label, token, enabled?, projects?, rateLimit?}`; labels/tokens must be unique. `rateLimit` is requests per minute (default 30). Missing `projects` allows all; an empty list allows none.
- Existing `API_TOKEN` remains a fallback but cannot bypass a configured disabled/restricted matching key.
- Rate limits are per credential within each Worker isolate; no distributed state is introduced.
- JSON stays limited to 16 KiB. Multipart contains one JSON `payload` and up to 3 `files`, each <= 5 MiB, total file bytes <= 10 MiB, body <= 11 MiB.
- Each delivery gets a generated notification ID, timestamp and authenticated sender label. Optional input `metadata` accepts `environment`, `workflow`, `run_id`, `commit` (each <= 100 characters).
- Optional `feedback: true` adds Bot-only acknowledgment/feedback buttons using `notifyd:ack:<id>`, `notifyd:feedback:<id>`, `notifyd:submit:<id>`. IDs are 1-64 ASCII letters/digits/underscore/hyphen.
- Interactions use `DISCORD_PUBLIC_KEY` and comma-separated `DISCORD_ALLOWED_GUILD_IDS`, `DISCORD_ALLOWED_CHANNEL_IDS`, `DISCORD_ALLOWED_USER_IDS`. All three lists are required for non-Ping interactions; DMs are rejected. Signed timestamps must be within 5 minutes.
- `/notifyd` is a small ephemeral connectivity response, optionally accepting `notification_id`. Acknowledgment updates the message; feedback opens a modal and submission updates the associated message. No agent dispatch or persistence is implied.
- Delivery retries at most 3 attempts for 429/5xx, honoring bounded Retry-After; network failures are not retried. Bot retries share a nonce. Webhook retries may duplicate messages.
- Wrangler's default type generation inferred required bindings from the pre-existing local `.env`, making local/CI results differ. `cf-typegen` and `cf-typecheck` explicitly use the empty `.env.types`; optional secrets are validated by the application.

## Verification

- `pnpm install --frozen-lockfile`: passed; lockfile unchanged.
- `pnpm check`: passed, including 67 Worker tests (20 existing, 33 sender, 14 interaction).
- `pnpm cf-typecheck`: passed with the deterministic `.env.types` configuration.
- `pnpm exec wrangler deploy --dry-run`: passed.
- Hono CLI request checks: `/health` 200, missing route 404, Interaction GET 405 with `Allow: POST`.
- `go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.7 .github/workflows/ci.yml`: passed. Remote GitHub Actions execution has not been triggered.
- API key script syntax/schema/random-key length: passed without printing generated credentials.
- `git diff --check`: passed.
- Review caught and fixed an Interaction body read that checked its size only after buffering; both APIs now cancel oversized streams while reading. Regression tests cover cancellation and early Content-Length rejection.
- Independent integration review: no confirmed high-severity findings. Its optional Pong-shape cleanup was applied, returning exactly `{type: 1}`; regression verified.

## Current state

- Implementation, local verification and independent review are complete. All 004/005 implementation acceptance criteria are covered; the original issue files are deliberately left unchanged because their pre-existing edits belong to the user. This issue records their current implementation state.
- Requested GPT-5.6 Luna is unavailable in this environment; current session models are used.
- The configured GPG signing key is absent in this environment. The local implementation commit uses a command-scoped signing override; repository/user Git configuration is unchanged.
- Production deployment, Discord command registration and live messages are outside this implementation verification.
