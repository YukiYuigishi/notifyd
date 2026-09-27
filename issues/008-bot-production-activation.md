# Activate Bot delivery and Discord Interactions in production

## Goal

Provision the corrected local Discord credentials, verify live Bot delivery and
Interactions, and restore the working Webhook version if production is faulty.

## Scope

- Validate the local Bot credential and explicit allowed users without exposing secrets.
- Add Bot and Interaction bindings atomically, preserving existing production secrets.
- Set this application's Interaction endpoint and register only the guild `/notifyd` command.
- Verify real JSON/attachment/button delivery, signed Discord Ping validation and API rejection paths.
- Request the user's Discord button/modal/slash-command checks; do not claim unperformed checks passed.
- Notify through notifyd and record deployment/rollback evidence here.

## Relevant files

- `src/discord.ts`, `src/routes/discord-interactions.ts`, `README.md`
- `PLAN.md`, `issues/007-production-deployment.md`
- Local ignored `.env` and `/home/arial/.bashrc` (read only; values never recorded).

## Acceptance criteria

- Verified Bot credentials, channel/guild and explicit user allowlist are provisioned.
- Health, notification auth/validation, real Bot notification and attachment delivery pass.
- Discord accepts the signed-Ping endpoint validation and `/notifyd` registration.
- Real acknowledgement/modal/slash interactions pass or remain explicitly pending user action.
- Any unexpected service failure triggers rollback and real delivery recovery verification.
- Existing user edits in issues 004/005 are untouched; no credentials are committed or logged.

## Rollback baseline

- Version: `c01bd5b0-5943-4a32-ba61-7b117720b498` (implementation `ffe4946`).
- Deployment: `2b50cb76-b293-4e36-b5ec-1888273e400f`, 100% traffic.
- Existing secrets: `API_TOKEN`, `DISCORD_WEBHOOK_URL`.
- Discord application: `1538764726060974192`; Interaction endpoint initially unset.
- Guild: `749983717178474637`; channel: `1538767180122820708`.
- Recovery: roll back to the exact baseline, verify health and a real Webhook notification,
  and undo only Discord endpoint/command changes made during this activation.

## Verification

- Updated local credential under the migration alias `DISCORD_API_KEY` returns HTTP 200
  for current application and target channel. Provision using canonical `DISCORD_BOT_TOKEN`.
- One explicit allowed user ID is present and has valid format; value not recorded here.
- Application Public Key is available from Discord; endpoint initially unset.
- Current Cloudflare deployment and existing secret names match the rollback baseline.
- First activation: all six new bindings provisioned; health 200, auth 401,
  invalid notification 422, unsigned/forged Interaction 401, real Bot JSON 204
  (`933668b2-e892-4e5e-8846-0e21dd7e2238`).
- Discord endpoint registration failed with HTTP 400 / error 50035. Rolled back
  immediately to the baseline; recovery health 200 and real Webhook delivery 204
  (`73581335-f0ef-4be0-a955-76909fc1ee55`).
- Recovery deployment: `4634c250-4652-417e-b2c8-96779ff96a88`; previous empty
  Discord endpoint restored; no command was created.
- Baseline version inspection confirms only the original two bindings; the
  configured Bot version is `7d5fe94c-d133-4bf3-a9f9-84b36da4ce16`. `secret list`
  reports latest uploaded bindings even after rollback; inspect version bindings
  and the active deployment to determine the configuration actually serving traffic.
- Retried the exact same Bot version without code or credential changes. All checks
  passed: health 200, missing auth 401, invalid notification 422, unsigned/forged
  Interaction 401, actual JSON delivery 204, attachment/buttons delivery 204.
- Discord accepted and persisted the Interaction endpoint. Sanitized live Worker
  observations recorded Discord validation requests returning 200 for the signed
  Ping and 401 for invalid-signature verification, without exceptions.
- The first endpoint-registration failure did not recur. Exact cause is unconfirmed;
  a transient validation/propagation failure immediately after provisioning is
  plausible, not proven. No code changes were necessary.
- Current deployment: `b9e048c7-9b27-4f1b-9e91-5d4d96f81e55`, version
  `7d5fe94c-d133-4bf3-a9f9-84b36da4ce16` at 100%, implementation `ffe4946`.
- Guild command `/notifyd` created with ID `1553616660026495006`, optional
  `notification_id` string (length 1–64); unrelated commands untouched.
- Live notification IDs:
  - JSON: `d1ff5a21-8e1d-41e7-b522-2d814e1cd24e`.
  - Acknowledgement test: `8cb82a6b-9fcb-4184-ab4c-4f8ff2d70bae` (実機テスト①).
  - Attachment/feedback test: `6309f58f-4a6c-41a5-882d-5adb804d270b` (実機テスト②),
    attachment `bot-deployment-check.txt`.
- Hono CLI health check returned 200 with `{ "status": "ok" }`.
- `pnpm check`: lint, TypeScript check and all 71 tests passed.
- Action-needed notification sent through the notifyd skill using the configured
  `/home/arial/.bashrc` environment: HTTP 204. User was also asked for the three
  manual checks in chat.
- On 2026-09-27 the user confirmed all three real Discord checks succeeded:
  1. 実機テスト①: 確認 changed the message to `Acknowledged.`.
  2. 実機テスト②: attachment inspection and feedback modal submission succeeded.
  3. `/notifyd` returned `notifyd is connected`.
  These are user-observed results, complementing the automated production checks.
- Completion notification sent through notifyd after the user's confirmation:
  HTTP 204. No additional production configuration or code changes were made.

## Operational references

- [Discord application settings API](https://docs.discord.com/developers/resources/application#edit-current-application)
  supports the Interaction endpoint update for the current Bot application.
- [Discord command registration](https://docs.discord.com/developers/interactions/application-commands#create-guild-application-command)
  supports adding a single guild command without replacing the command collection.
- [Cloudflare Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
  documents versioned secret deployment.

## Current state

- Complete: production activation, automated checks and user-operated live
  acknowledgement, attachment/feedback modal and slash-command verification passed.
- No remaining user actions or known blockers for this deployment. No further
  rollback is needed; the successful Bot version remains deployed.
- Existing user edits in issues 004/005 and local environment files are untouched.
