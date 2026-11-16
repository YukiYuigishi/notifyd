#!/usr/bin/env python3
"""Isolated installer integration tests: real Git, fake Codex, no network."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
FAKE_CODEX = r'''#!/usr/bin/env python3
import json, os, pathlib, shutil, sys
args = sys.argv[1:]
root = pathlib.Path(os.environ["TEST_SOURCE"])
home = pathlib.Path(os.environ["CODEX_HOME"])
mode = os.environ.get("TEST_MODE", "")
manifest = json.loads((root / "plugins/notifyd-notify/.codex-plugin/plugin.json").read_text())
if args == ["plugin", "--help"]:
    sys.exit(1 if mode == "unsupported" else 0)
if args == ["plugin", "marketplace", "list", "--json"]:
    registered = "/different/source" if mode == "collision" else str(root)
    print(json.dumps({"marketplaces": [{"name": "notifyd", "root": registered}]}))
elif args == ["plugin", "add", "notifyd-notify@notifyd"]:
    (home / "install-called").touch()
    dest = home / "plugins/cache/notifyd/notifyd-notify" / manifest["version"]
    shutil.copytree(root / "plugins/notifyd-notify", dest, dirs_exist_ok=True)
    if mode == "mismatch":
        (dest / ".codex-plugin/plugin.json").write_text("{}")
elif args == ["plugin", "list", "--marketplace", "notifyd", "--json"]:
    print(json.dumps({"installed": [{"pluginId": "notifyd-notify@notifyd", "installed": True,
        "enabled": mode != "disabled", "version": manifest["version"],
        "source": {"source": "local", "path": "/wrong/source" if mode == "wrong-source" else str(root / "plugins/notifyd-notify")}}]}))
else:
    sys.exit("Unexpected fake CLI arguments: " + repr(args))
'''


class InstallerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.seed, self.repo, self.bare = (self.base / p for p in ("seed", "checkout", "origin.git"))
        self.seed.mkdir()
        for item in ("scripts/install-notifyd-skill.sh", ".agents/plugins/marketplace.json"):
            target = self.seed / item
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / item, target)
        shutil.copytree(ROOT / "plugins", self.seed / "plugins")
        self.git(self.seed, "init", "-b", "main")
        self.commit(self.seed, "initial")
        self.run_cmd("git", "clone", "--bare", str(self.seed), str(self.bare))
        self.run_cmd("git", "clone", str(self.bare), str(self.repo))
        self.git(self.seed, "remote", "add", "origin", str(self.bare))
        self.bin = self.base / "bin"
        self.bin.mkdir()
        (self.bin / "codex").write_text(FAKE_CODEX)
        (self.bin / "codex").chmod(0o755)
        self.codex_dir = self.base / "codex-home"
        self.codex_dir.mkdir()

    def run_cmd(self, *args):
        return subprocess.run(args, check=True, capture_output=True, text=True).stdout.strip()

    def git(self, repo, *args):
        return self.run_cmd("git", "-C", str(repo), *args)

    def commit(self, repo, message):
        self.git(repo, "add", ".")
        self.git(repo, "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                 "-c", "commit.gpgsign=false", "commit", "-m", message)

    def install(self, *args, mode=""):
        env = dict(os.environ, PATH=f"{self.bin}:{os.environ['PATH']}",
                   CODEX_HOME=str(self.codex_dir), TEST_SOURCE=str(self.repo), TEST_MODE=mode)
        return subprocess.run(["bash", str(self.repo / "scripts/install-notifyd-skill.sh"), *args],
                              env=env, capture_output=True, text=True)

    def test_fast_forward_and_verified_install(self):
        manifest = self.seed / "plugins/notifyd-notify/.codex-plugin/plugin.json"
        data = json.loads(manifest.read_text())
        data["version"] = "test-new-version"
        manifest.write_text(json.dumps(data))
        self.commit(self.seed, "new source version")
        self.git(self.seed, "push", "origin", "main")
        result = self.install()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("version test-new-version", result.stdout)
        self.assertEqual(self.git(self.repo, "rev-parse", "HEAD"), self.git(self.seed, "rev-parse", "HEAD"))

    def test_divergence_preserves_local_commit_and_does_not_install(self):
        for repo in (self.seed, self.repo):
            (repo / "branch-file").write_text(str(repo))
            self.commit(repo, "independent commit")
        self.git(self.seed, "push", "origin", "main")
        before = self.git(self.repo, "rev-parse", "HEAD")
        result = self.install()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("diverged", result.stderr)
        self.assertEqual(before, self.git(self.repo, "rev-parse", "HEAD"))
        self.assertFalse((self.codex_dir / "install-called").exists())

    def test_dirty_source_preserved_and_explicit_opt_out_works(self):
        note = self.repo / "user-note"
        note.write_text("preserve me")
        result = self.install()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("local changes", result.stderr)
        self.assertFalse((self.codex_dir / "install-called").exists())
        result = self.install("--skip-update")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(note.read_text(), "preserve me")
        self.assertIn("refresh skipped", result.stdout)

    def test_cache_mismatch_never_reports_success(self):
        result = self.install(mode="mismatch")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("source/cache mismatch", result.stderr)
        self.assertNotIn("Verified Codex plugin", result.stdout)

    def test_disabled_install_never_reports_success(self):
        result = self.install(mode="disabled")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("not installed and enabled", result.stderr)

    def test_marketplace_collision_is_not_overwritten(self):
        result = self.install(mode="collision")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("points elsewhere", result.stderr)
        self.assertFalse((self.codex_dir / "install-called").exists())

    def test_wrong_installed_source_never_reports_success(self):
        result = self.install(mode="wrong-source")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("different source", result.stderr)

    def test_unsupported_cli_does_not_install(self):
        result = self.install(mode="unsupported")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("does not support", result.stderr)
        self.assertFalse((self.codex_dir / "install-called").exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
