import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class RebaseRunTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        base = Path(self.temp.name)
        self.upstream = base / "upstream"
        self.upstream.mkdir()
        self.git(self.upstream, "init", "-q", "-b", "main")
        self.git(self.upstream, "config", "user.name", "Upstream Test")
        self.git(self.upstream, "config", "user.email", "upstream@example.invalid")
        (self.upstream / "upstream.txt").write_text("0\n")
        self.pin = self.commit(self.upstream, "pin")

        # One series patch on top of the pin
        (self.upstream / "series.txt").write_text("series\n")
        series = self.commit(self.upstream, "[Web] Add series file")
        patch = subprocess.check_output(
            ["git", "format-patch", "--zero-commit", "-1", series, "--stdout"],
            cwd=self.upstream,
            text=True,
        )
        self.git(self.upstream, "reset", "-q", "--hard", self.pin)
        self.commits = []
        for number in range(1, 31):
            (self.upstream / "upstream.txt").write_text(f"{number}\n")
            self.commits.append(self.commit(self.upstream, f"upstream {number}"))

        self.root = base / "fork"
        (self.root / "scripts").mkdir(parents=True)
        (self.root / "patches").mkdir()
        for name in ("rebase-run.py", "rebase-series.sh", "rebase-gates.py"):
            shutil.copy(ROOT / "scripts" / name, self.root / "scripts" / name)
        (self.root / "scripts" / "rebase-series.sh").chmod(0o755)
        (self.root / "Justfile").write_text(
            f'metrolist_pin := "{self.pin}"\n'
            f'metrolist_remote := "{self.upstream}"\n'
        )
        (self.root / "README.md").write_text(f"Pin {self.pin}\n")
        (self.root / "patches" / "README.md").write_text(
            f"Pin {self.pin}\n\n1 patches:\n\n"
            "- `0001-Web-Add-series-file.patch` [Web] Add series file\n"
        )
        (self.root / "patches" / "0001-Web-Add-series-file.patch").write_text(patch)
        self.git(self.root, "init", "-q", "-b", "main")
        self.git(self.root, "config", "user.name", "Fork Test")
        self.git(self.root, "config", "user.email", "fork@example.invalid")
        self.commit(self.root, "fork")

    def git(self, cwd, *args):
        return subprocess.check_output(
            ["git", *args], cwd=cwd, text=True
        ).strip()

    def commit(self, cwd, subject):
        self.git(cwd, "add", "-A")
        self.git(cwd, "commit", "-q", "-m", subject)
        return self.git(cwd, "rev-parse", "HEAD")

    def run_runner(self, *args):
        env = os.environ.copy()
        env["METROLIST_REMOTE"] = str(self.upstream)
        return subprocess.run(
            [sys.executable, str(self.root / "scripts" / "rebase-run.py"), *args],
            cwd=self.root,
            env=env,
            check=False,
            capture_output=True,
            text=True,
        )

    def test_check_caps_target_at_24_and_exits_3(self):
        result = self.run_runner("--check")
        self.assertEqual(result.returncode, 3, result.stdout + result.stderr)
        self.assertIn(
            f"state=drift pin={self.pin} target={self.commits[23]} "
            "drift=30 advance=24 remaining=6",
            result.stdout,
        )

    def test_no_gradle_replay_exports_and_moves_pin(self):
        target = self.commits[23]
        result = self.run_runner("--tip", target, "--no-gradle")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Exported without Gradle", result.stdout)
        self.assertIn(target, (self.root / "Justfile").read_text())
        self.assertIn(target, (self.root / "README.md").read_text())
        patches = list((self.root / "patches").glob("*.patch"))
        self.assertEqual(len(patches), 1)
        self.assertIn("series.txt", patches[0].read_text())


if __name__ == "__main__":
    unittest.main()
