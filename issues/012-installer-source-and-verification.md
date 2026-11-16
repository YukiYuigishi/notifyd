# Installer source refresh and installation verification

## Goal

Do not report an updated notification skill merely because `codex plugin add`
returned success. Refresh the configured source safely and verify the installed
version and content.

## Scope / relevant files

- `scripts/install-notifyd-skill.sh`
- `scripts/test-install-notifyd-skill.py`
- Codex only; OpenCode and skill content changes are out of scope.

## Acceptance criteria

- Default installation fetches the current branch's configured upstream and
  fast-forwards only. Dirty worktrees, missing upstreams and divergent histories
  stop without resetting, stashing, or installing.
- `--skip-update` explicitly installs a reviewed local source without claiming
  that it is the latest published version.
- Verify the enabled installed version and cached files against the source.
- A marketplace-name collision, stale cache or unsupported CLI fails clearly.
- Preserve unrelated user files and configuration.

## Verification

- `bash -n scripts/install-notifyd-skill.sh`: passed.
- `python3 scripts/test-install-notifyd-skill.py`: 8 isolated tests passed.
- Tests use real temporary Git repositories and a fake Codex CLI, with no network.
  They cover actual remote fast-forward, divergence preservation, dirty source
  preservation / explicit opt-out, stale cache, disabled install, source mismatch,
  marketplace collision and unsupported CLI.
- The live CLI supports `plugin list --marketplace notifyd --json`; filtering
  avoids unrelated remote marketplace discovery during verification.
- Actual dev1 installation is tracked by the parent task; this test suite does
  not install or modify a real plugin.

## Current state

The known GitHub remote, local source and dev1 source contain the v1 API skill.
No v2 distribution has yet been identified. This change cannot manufacture or
claim a v2 update. Installer implementation and isolated verification are complete.

## dev1 live verification (2026-11-16)

- Installer patch deployed as dev1 commit `a5ae16e` (arial `17f2d12`).
- Repository history, working edits and Codex config backed up under
  `~/.local/state/notifyd-backups/20261116T134230Z` on dev1.
- Ran with explicit `--skip-update` to preserve the reviewed local source and
  existing uncommitted work. Real Codex install succeeded; enabled version
  `0.1.0+codex.20260927044219` and all three cached plugin files verified.
- All eight installer tests also passed on dev1. SHA-256 checks confirmed
  existing PLAN.md and untracked issue011 were unchanged.
- v2 rollout remains blocked on identifying the intended v2 source; asked user.
  No claim of a v2 deployment, no OpenCode update, and no test notification sent.
