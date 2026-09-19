#!/usr/bin/env bash
set -euo pipefail

script_dir=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo_root=$(CDPATH= cd -- "${script_dir}/.." && pwd)
plugin_name='notifyd-notify'
marketplace_name='notifyd'
marketplace_root="$repo_root"
plugin_dir="$repo_root/plugins/$plugin_name"

if ! command -v codex >/dev/null 2>&1; then
  echo 'codex command not found. Install Codex CLI before running this script.' >&2
  exit 1
fi

if [[ ! -f "$repo_root/.agents/plugins/marketplace.json" ]]; then
  echo "Missing repository marketplace: $repo_root/.agents/plugins/marketplace.json" >&2
  exit 1
fi

if [[ ! -f "$plugin_dir/.codex-plugin/plugin.json" ]]; then
  echo "Missing plugin manifest: $plugin_dir/.codex-plugin/plugin.json" >&2
  exit 1
fi

marketplaces_json=$(codex plugin marketplace list --json)
if ! python3 -c '
import json
import sys

root = sys.argv[1]
data = json.load(sys.stdin)
raise SystemExit(0 if any(item.get("root") == root for item in data.get("marketplaces", [])) else 1)
' "$marketplace_root" <<<"$marketplaces_json"; then
  codex plugin marketplace add "$marketplace_root"
fi

plugins_json=$(codex plugin list --json)
if python3 -c '
import json
import sys

plugin_id = sys.argv[1]
data = json.load(sys.stdin)
raise SystemExit(0 if any(item.get("pluginId") == plugin_id and item.get("installed") for item in data.get("installed", [])) else 1)
' "${plugin_name}@${marketplace_name}" <<<"$plugins_json"; then
  echo "${plugin_name}@${marketplace_name} is already installed."
else
  codex plugin add "${plugin_name}@${marketplace_name}"
fi

echo "Installed ${plugin_name}@${marketplace_name} from ${repo_root}."
