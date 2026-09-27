# Deploy and verify production with rollback

## Goal

Deploy the reviewed implementation from `233e49a`, verify production behavior,
and roll back to the recorded previous version if deployed behavior is faulty.

## Scope

- Inspect the current deployment and available notification/Discord configuration without exposing credentials.
- Record an exact rollback target before changing production.
- Deploy the implementation and any verified, necessary configuration.
- Exercise real notification delivery and attachment support plus authentication/validation/Interaction rejection paths.
- Verify actual Discord Interactions if application credentials and user authorization details are available; clearly record any remaining manual validation.
- Roll back on unexpected production failures and verify recovery.
- Fix a confirmed implementation regression with a Worker-runtime regression test before retrying the deployment under the same rollback policy.
- Notify the user through notifyd using the environment from `/home/arial/.bashrc`.

## Relevant files

- `src/`, `test/`, `wrangler.jsonc`, `README.md`
- `issues/006-004-005-integration.md`
- `PLAN.md`

## Acceptance criteria

- Pre-deployment version and baseline behavior are recorded.
- Local checks pass before deployment.
- Production health, authentication, validation and real delivery pass, or the previous version is restored and recovery is verified.
- Credentials are not printed, logged or committed. Existing user changes in issues 004/005 remain untouched.
- Required user actions and verification limitations are explicitly reported.

## Verification

- `pnpm check`: 67 tests, lint and typecheck passed.
- `pnpm cf-typecheck`: passed.
- Production baseline: health 200, missing auth 401, authenticated invalid payload 422.
- Current production Secrets: `API_TOKEN`, `DISCORD_WEBHOOK_URL`; no Bot or Interaction configuration.
- Local migration alias `DISCORD_API_KEY` failed read-only Discord application and channel requests with HTTP 401. It will not be provisioned to production.
- Baseline live notification: HTTP 204.
- Deployed version `6780d32e-9028-4b06-8bc2-e469022172d0` (deployment `3ef7371e-0306-4516-9ce9-44b555c72642`) at 100% with existing Secrets preserved.
- New-version checks passed: health 200, method handling 405, unknown route 404, missing/invalid auth 401, invalid payload 422, malformed JSON 400, oversized body 413, unsigned Interaction 401, Interaction GET 405, unavailable Webhook feedback rejected with 422.
- **Failed:** real JSON notification with standard metadata returned HTTP 502. Attachment verification was skipped immediately after this failure.
- Automatically rolled back to `654e67b9-42f0-4a2d-b5f9-6e809643e41c`; deployment state confirms the old version at 100%.
- Recovery verification: health HTTP 200 and real notification HTTP 204.
- Rollback deployment: `5ec8d007-9d4d-433e-993c-e2d968d35113`, created at `2026-09-27T02:33:01.779748Z`.
- Confirmed cause: `src/discord.ts` supplied `redirect: 'error'` to fetch. A local workerd/Miniflare probe with the configured compatibility date rejects that RequestInit with `Invalid redirect value`; `redirect: 'manual'` is accepted. Mocking global fetch previously bypassed this runtime validation.
- Corrective commit `ffe4946`: use manual redirect handling and retain non-2xx rejection; validate outgoing RequestInit with the actual Workers Request constructor in regression tests for both Bot and Webhook delivery/redirect rejection.
- Corrective verification: all 71 tests, lint, typecheck and `pnpm cf-typecheck` passed.
- Corrective deployment `2b50cb76-b293-4e36-b5ec-1888273e400f`: version `c01bd5b0-5943-4a32-ba61-7b117720b498` at 100%, tagged with `ffe4946`.
- All 14 production smoke checks passed after the fix, including real JSON notification and multipart attachment delivery (HTTP 204 with distinct `X-Notification-ID` values), health, routing, authentication, validation and unsigned-Interaction rejection.
- JSON test notification ID: `1363e6e3-f778-41fc-985a-d8085db9b105`.
- Attachment test notification ID: `94411600-8cb5-46f8-bae3-864d74019cf8`; attachment `deployment-check.txt`.
- No second rollback was needed. Successful HTTP 204 verifies the Worker received a successful Discord API response; visual rendering was not inspected through a Discord client.
- Final production-state check confirmed corrected version `c01bd5b0-5943-4a32-ba61-7b117720b498` at 100% traffic and the unchanged production Secret names.
- Completion/action-needed notification sent through notifyd using `/home/arial/.bashrc` configuration: HTTP 204.

## Rollback target

- Worker: `notifyd`
- Previous deployment: `d88068bc-37df-4369-9126-8a43a05ebeee`
- Previous version at 100%: `654e67b9-42f0-4a2d-b5f9-6e809643e41c`
- Recovery command: `pnpm exec wrangler rollback 654e67b9-42f0-4a2d-b5f9-6e809643e41c --yes --message "Rollback after production verification failure"`
- No persistent resources or pre-existing Secrets are being changed for the initial deployment.

## Current state

- Follow-up: updated credentials are valid and Bot/Interaction activation is now
  tracked in [issue 008](008-bot-production-activation.md). The original credential
  blocker below describes the state at completion of this deployment task.
- User explicitly authorized deployment, live verification and rollback on faulty behavior.
- The first deployment failed real notification verification and was rolled back immediately; rollback recovery was verified before any retry.
- Production is now running the corrected `ffe4946` implementation after all production smoke checks passed. Existing Secrets were preserved throughout.
- User was asked to configure a valid `DISCORD_BOT_TOKEN` and `DISCORD_ALLOWED_USER_IDS` in `.env` for Bot/Interaction live verification; Webhook deployment and verification can proceed independently.
- Bot delivery and positive Discord-signed interactions remain unconfigured/unverified in production because the available Bot credential is rejected with HTTP 401. This is a pre-existing configuration blocker, separate from the fixed deployment regression.
- Next user action for those features: configure a valid Bot token and the allowed Discord user IDs without sharing secret values in chat. Application Public Key and channel/guild information can then be inspected and provisioned with those credentials.
- Local changes are committed with a command-scoped signing override because the configured GPG private key is unavailable; Git configuration is unchanged.
