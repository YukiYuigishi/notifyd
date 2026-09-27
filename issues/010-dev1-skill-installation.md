# Install the updated notification skill on dev1

## Goal

Install the Japanese/multiline notifyd skill on the user's `ssh dev1` host and
verify the installed version and an authenticated notification from that host.

## Scope

- Connect through the existing `dev1` SSH alias as its configured user.
- Refresh only the existing notifyd plugin source and installer, preserving other work.
- Use the existing local marketplace and Codex CLI; do not hand-edit caches/configuration.
- Keep existing notification credentials on dev1; do not copy server/Discord secrets.
- Verify installed/source content and send one concise completion/test notification.

## Relevant files

- Local `plugins/notifyd-notify/`, `scripts/install-notifyd-skill.sh`, `PLAN.md`.
- Remote `/home/wiki/notifyd/plugins/notifyd-notify/` and the same repository's installer.
- Remote existing Codex plugin installation and `/home/wiki/.bashrc` environment (values not recorded).

## Acceptance criteria

- Plugin `notifyd-notify@notifyd` is enabled on dev1 at `0.1.0+codex.20260927044219`.
- Installed skill, UI metadata and manifest match the validated source.
- Notification from dev1 succeeds with HTTP 204, or any missing configuration is reported.
- Existing credentials, unrelated plugins, repository changes and server deployment are preserved.
- New-thread requirement and verification results are recorded.

## Verification

- SSH connection succeeded: configured user `wiki`, hostname `yukari-workspace`.
- Existing remote repository `/home/wiki/notifyd` is clean at `a07a734`.
- Existing source plugin version is `0.1.0`; marketplace `notifyd` points to this local repository.
- Remote Codex CLI: `/home/wiki/.local/bin/codex`, version `0.157.1`.
- Interactive Bash environment already supplies both notification variables; values were not printed.
- Transferred only the three plugin files and installer from committed source
  `d9c5608`; the remote application's code and existing configuration were not updated.
- Remote marketplace name, plugin manifest and skill validation passed.
- Ran the updated installer against the existing marketplace; installation succeeded
  at version `0.1.0+codex.20260927044219` and is enabled.
- Remote plugin source, installed cache and local committed source have matching
  SHA-256 hashes for the manifest, skill and UI metadata.
- A Japanese multiline completion notification sent **from dev1**, using its
  existing Bash environment and installed skill's example, returned HTTP 204.
- Remote `git diff --check` passed; only the intended plugin/installer paths changed.
- Remote changes and verification record committed as `9dc32c3`; remote worktree
  is clean. The original branch's unrelated application code remains unchanged.

## Current state

- Complete. No credential/environment changes or additional setup are needed.
- Start a new Codex thread on dev1 to pick up the updated skill.
- No production deployment or unrelated plugin change was performed.
