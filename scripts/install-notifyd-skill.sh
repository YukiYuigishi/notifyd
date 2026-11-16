#!/usr/bin/env bash
set -euo pipefail

# Keep the function in memory: a fast-forward may replace this script on disk.
main() {
  local script_dir repo_root plugin_dir codex_root skip_update=false
  local branch remote merge_ref upstream marketplaces_json registration installed_json
  script_dir=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
  repo_root=$(CDPATH= cd -- "${script_dir}/.." && pwd)
  plugin_dir="$repo_root/plugins/notifyd-notify"
  codex_root="${CODEX_HOME:-$HOME/.codex}"

  case "${1:-}" in
    --skip-update) skip_update=true; shift ;;
    -h|--help)
      echo 'Usage: install-notifyd-skill.sh [--skip-update]'
      echo 'Default: fetch configured upstream, fast-forward safely, install and verify Codex plugin.'
      echo '--skip-update: install a reviewed local source; do not fetch or claim latest version.'
      echo 'OpenCode installations are not changed. CODEX_HOME selects the Codex installation.'
      return ;;
    '') ;;
    *) echo "Unknown option: $1" >&2; return 1 ;;
  esac
  [[ $# -eq 0 ]] || { echo 'Unexpected arguments.' >&2; return 1; }
  for dependency in codex python3 git; do
    command -v "$dependency" >/dev/null 2>&1 || {
      echo "$dependency command not found; install it or add it to PATH." >&2
      return 1
    }
  done
  codex plugin --help >/dev/null 2>&1 || {
    echo 'This Codex CLI does not support plugin management. Update Codex first.' >&2
    return 1
  }

  if [[ "$skip_update" == false ]]; then
    [[ -z "$(git -C "$repo_root" status --porcelain)" ]] || {
      echo 'Source worktree has local changes. Preserve/review them first, or explicitly use --skip-update.' >&2
      return 1
    }
    branch=$(git -C "$repo_root" symbolic-ref --quiet --short HEAD) || {
      echo 'Source is detached; select a branch with an upstream or use --skip-update.' >&2
      return 1
    }
    remote=$(git -C "$repo_root" config --get "branch.$branch.remote") || {
      echo 'Source branch has no configured upstream remote.' >&2; return 1;
    }
    merge_ref=$(git -C "$repo_root" config --get "branch.$branch.merge") || {
      echo 'Source branch has no configured upstream branch.' >&2; return 1;
    }
    [[ "$remote" != '.' && "$merge_ref" == refs/heads/* ]] || {
      echo 'Source upstream must be a branch on a configured remote.' >&2; return 1;
    }
    git -C "$repo_root" fetch -- "$remote" "$merge_ref"
    upstream=$(git -C "$repo_root" rev-parse FETCH_HEAD)
    if git -C "$repo_root" merge-base --is-ancestor HEAD "$upstream"; then
      git -C "$repo_root" merge --ff-only "$upstream"
    elif git -C "$repo_root" merge-base --is-ancestor "$upstream" HEAD; then
      echo 'Source includes local commits ahead of upstream; preserving them (not a published-version guarantee).'
    else
      echo 'Source and upstream have diverged. Reconcile them manually; nothing was installed.' >&2
      return 1
    fi
  else
    echo 'Source refresh skipped explicitly; verifying the local source only.'
  fi

  [[ -f "$repo_root/.agents/plugins/marketplace.json" && -f "$plugin_dir/.codex-plugin/plugin.json" ]] || {
    echo 'Missing notifyd marketplace or plugin manifest.' >&2; return 1;
  }
  marketplaces_json=$(codex plugin marketplace list --json)
  registration=$(python3 - "$repo_root" "$marketplaces_json" <<'PY'
import json
import pathlib
import sys
root = pathlib.Path(sys.argv[1]).resolve()
items = json.loads(sys.argv[2])["marketplaces"]
named = [item for item in items if item.get("name") == "notifyd"]
if named and (len(named) != 1 or pathlib.Path(named[0].get("root", "")).resolve() != root):
    sys.exit("Marketplace name 'notifyd' points elsewhere; inspect it before changing configuration.")
if not named and any(pathlib.Path(item.get("root", "")).resolve() == root for item in items):
    sys.exit("Source is registered under a different marketplace name; inspect the registration first.")
manifest = json.loads((root / ".agents/plugins/marketplace.json").read_text())
if manifest.get("name") != "notifyd":
    sys.exit("Source marketplace is not named notifyd.")
plugin = next((p for p in manifest.get("plugins", []) if p.get("name") == "notifyd-notify"), {})
source = plugin.get("source", {})
if source.get("source") != "local" or (root / source.get("path", "")).resolve() != root / "plugins/notifyd-notify":
    sys.exit("Marketplace does not point to the expected local plugin source.")
print("present" if named else "missing")
PY
  )
  if [[ "$registration" == missing ]]; then
    codex plugin marketplace add "$repo_root"
  fi
  codex plugin add 'notifyd-notify@notifyd'
  installed_json=$(codex plugin list --marketplace notifyd --json)
  python3 - "$plugin_dir" "$codex_root" "$installed_json" <<'PY'
import hashlib
import json
import pathlib
import sys
source, home = map(pathlib.Path, sys.argv[1:3])
manifest = json.loads((source / ".codex-plugin/plugin.json").read_text())
version = manifest.get("version")
if manifest.get("name") != "notifyd-notify" or not isinstance(version, str) or not version or version in (".", "..") or "/" in version or "\\" in version:
    sys.exit("Invalid source plugin name/version.")
plugins = json.loads(sys.argv[3]).get("installed", [])
plugin = next((p for p in plugins if p.get("pluginId") == "notifyd-notify@notifyd"), {})
if not plugin.get("installed") or plugin.get("enabled") is not True or plugin.get("version") != version:
    sys.exit("Installation verification failed: expected version is not installed and enabled.")
installed_source = plugin.get("source", {})
if installed_source.get("source") != "local" or pathlib.Path(installed_source.get("path", "")).resolve() != source.resolve():
    sys.exit("Installation verification failed: plugin references a different source.")
cache = home / "plugins/cache/notifyd/notifyd-notify" / version
if not cache.is_dir():
    sys.exit(f"Installation verification failed: expected cache missing: {cache}")
def hashes(root):
    return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in root.rglob("*") if p.is_file()}
expected, actual = hashes(source), hashes(cache)
if expected != actual:
    different = sorted(k for k in expected.keys() | actual.keys() if expected.get(k) != actual.get(k))
    sys.exit("Installation verification failed: source/cache mismatch: " + ", ".join(different))
print(f"Verified Codex plugin notifyd-notify@notifyd version {version}; {len(expected)} cached files match source (SHA-256).")
PY
  echo "Source commit: $(git -C "$repo_root" rev-parse --short HEAD)"
  echo 'OpenCode is not updated by this Codex installer.'
  echo '更新したスキルを利用するには、新しいCodexスレッドを開始してください。'
}

main "$@"
