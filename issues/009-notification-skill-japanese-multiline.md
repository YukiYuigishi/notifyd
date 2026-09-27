# Refresh the notification skill with Japanese and multiline examples

## Goal

Update the distributed and locally installed notifyd skill for the current API,
with Japanese examples and reliable multiline notification guidance.

## Scope

- Rewrite skill guidance/examples in Japanese; keep normal JSON calls compatible.
- Explain newline encoding, optional feedback/metadata and explicitly requested attachments.
- Preserve secret handling and the boundary between sending notifications and deployment.
- Localize existing skill/plugin presentation without changing identifiers or invocation policy.
- Ensure the existing installer refreshes an already-installed local plugin.
- Validate examples and multiline delivery, refresh the local plugin via the supported
  cachebuster/reinstall workflow, and notify completion through notifyd.
- No Worker behavior change or production redeployment is needed if newline delivery already works.

## Relevant files

- `plugins/notifyd-notify/skills/notifyd-notify/SKILL.md`
- `plugins/notifyd-notify/skills/notifyd-notify/agents/openai.yaml`
- `plugins/notifyd-notify/.codex-plugin/plugin.json`
- `scripts/install-notifyd-skill.sh`, `README.md`, `test/notify.test.ts`, `PLAN.md`

## Acceptance criteria

- Japanese examples parse as valid JSON and preserve intended newlines, quotes and backslashes.
- Existing URL, Bearer token, required fields and HTTP 204 behavior stay unchanged.
- Feedback is optional and Bot-only; attachments are not selected or sent without task authorization.
- Skill/plugin validators and relevant local tests pass.
- Reinstall updates the installed cache to match the edited source without manual cache/marketplace edits.
- Any new-thread requirement is reported; existing user changes in issues 004/005 remain untouched.

## Verification

- Existing local marketplace `notifyd` points to this repository's plugin source.
- Current installed plugin is enabled at version `0.1.0`.
- Initial plugin validation passed; current API already forwards `summary` unchanged to the Embed description.
- `skill-creator` quick validator and `plugin-creator` plugin validator passed.
- Shell syntax and mocked curl execution passed for both skill examples: Japanese
  JSON, real newlines and normalized endpoint path preserved. Quoted-heredoc testing
  also preserved apostrophes, quotes, backslashes, literal `\\n` and shell-like text;
  a missing API token stopped before sending. No real credentials/network used in these checks.
- Installer mocks passed for existing marketplace, missing marketplace and install
  failure; an existing installation is no longer skipped and failures propagate.
- `pnpm check`: lint, TypeScript and all 73 Worker tests passed. The two added
  regressions verify Japanese/newline/escaped-text preservation for Bot and Webhook.
- Hono CLI `/health`: HTTP 200 with `{ "status": "ok" }`.
- `plugin-creator` cachebuster helper generated `0.1.0+codex.20260927044219`;
  `./scripts/install-notifyd-skill.sh` refreshed the local `notifyd` marketplace plugin.
- `codex plugin list --json` confirms the new version is enabled, and the installed
  manifest, skill and UI metadata match the source files byte-for-byte.
- Used the updated installed skill's curl/heredoc example with an actual Japanese
  multiline completion message: production HTTP 204. Client rendering was not
  independently inspected; newline preservation is covered by the Worker tests.
- `git diff --check`: passed. Existing edits in issues 004/005 are untouched.

## References and decisions

- [OpenAI official skill guidance](https://developers.openai.com/plugins/build/skills)
  informed the focused, self-contained instructions and representative example tests.
- [OpenAI official plugin packaging guidance](https://developers.openai.com/plugins/build/plugins)
  and the installed CLI confirmed the local marketplace/source relationship. Existing
  compatible packaging was retained; no marketplace or global config was hand-edited.
- The server already supports multiline text. Changes are confined to skill/plugin
  content, installer, docs and regression tests; no production redeployment or Secret change.

## Current state

- Complete. Updated source and installed plugin are verified; completion notification sent.
- Start a new Codex thread to pick up the updated skill. No credential changes are needed.
