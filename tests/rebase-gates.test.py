import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "rebase-gates.py"


class RebaseGateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.repo = self.root / "rebase-metrolist"
        self.repo.mkdir()
        self.git("init", "-q")
        self.git("config", "user.name", "Gate Test")
        self.git("config", "user.email", "gate-test@example.invalid")
        (self.repo / "gradlew").write_text(
            "#!/bin/sh\n"
            'printf "%s\\n" "$*" >> "$GATE_LOG"\n'
            'if [ -n "${GATE_WARNING:-}" ]; then\n'
            '  printf "w: shared/src/commonMain/Fixture.kt:4: warning: %s\\n" '
            '"$GATE_WARNING"\n'
            "fi\n"
        )
        (self.repo / "gradlew").chmod(0o755)
        (self.repo / "shared").mkdir()
        (self.repo / "shared" / ".keep").write_text("shared\n")
        (self.repo / "upstream.txt").write_text("pin\n")
        self.pin = self.commit("pin")

        (self.repo / "one.txt").write_text("old one\n")
        self.old_one = self.commit("old patch one")
        self.add_modules()
        self.old_two = self.commit("old patch two")
        (self.repo / "three.txt").write_text("old three\n")
        self.old_three = self.commit("old patch three")
        self.git("update-ref", "refs/rebase/old", self.old_three)

        self.git("checkout", "-q", "--detach", self.pin)
        (self.repo / "upstream.txt").write_text("new tip\n")
        self.tip = self.commit("new upstream tip")
        (self.repo / "one.txt").write_text("new one\n")
        self.new_one = self.commit("new patch one")
        self.add_modules()
        self.new_two = self.commit("new patch two")
        (self.repo / "three.txt").write_text("new three\n")
        self.new_three = self.commit("new patch three")
        self.git("remote", "add", "origin", str(self.repo))
        self.gate_log = self.root / "gradle-calls.log"

    def git(self, *args):
        return subprocess.check_output(
            ["git", *args], cwd=self.repo, text=True
        ).strip()

    def commit(self, subject):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", subject)
        return self.git("rev-parse", "HEAD")

    def add_modules(self):
        for name in ("desktopApp", "webApp", "proxy"):
            directory = self.repo / name
            directory.mkdir(exist_ok=True)
            (directory / ".keep").write_text(f"{name}\n")

    def run_gate(self, action, warning=None):
        env = os.environ.copy()
        env["GATE_LOG"] = str(self.gate_log)
        if warning is not None:
            env["GATE_WARNING"] = warning
        else:
            env.pop("GATE_WARNING", None)
        return subprocess.run(
            [
                sys.executable,
                str(SCRIPT),
                action,
                str(self.repo),
                self.pin,
                self.tip,
            ],
            capture_output=True,
            text=True,
            env=env,
        )

    def test_changed_patch_gate_uses_tree_and_reuses_successes(self):
        first = self.run_gate("patches")
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertIn("Changed patches: 2; passed: 2 built, 0 reused", first.stdout)

        calls = self.gate_log.read_text().splitlines()
        self.assertEqual(len(calls), 2)
        self.assertIn(":shared:compileKotlinDesktop", calls[0])
        self.assertNotIn(":desktopApp:compileKotlinJvm", calls[0])
        self.assertIn(":desktopApp:compileKotlinJvm", calls[1])
        self.assertIn(":webApp:compileKotlinWasmJs", calls[1])
        self.assertIn(":proxy:compileKotlin", calls[1])
        self.assertNotIn("one.txt", first.stdout)

        second = self.run_gate("patches")
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertIn("Changed patches: 2; passed: 0 built, 2 reused", second.stdout)
        self.assertEqual(len(self.gate_log.read_text().splitlines()), 2)

    def test_tip_gate_rejects_warning_not_in_baseline(self):
        baseline = self.run_gate("baseline", warning="existing warning")
        self.assertEqual(baseline.returncode, 0, baseline.stderr)

        tip = self.run_gate("tip", warning="new warning")
        self.assertNotEqual(tip.returncode, 0)
        self.assertIn("new warning", tip.stderr)
        self.assertIn("Tip gate introduced warnings", tip.stderr)

    def test_tree_verification_includes_untracked_inputs(self):
        logs = self.repo.with_name("gates-metrolist") / self.tip
        logs.mkdir(parents=True)
        tree = self.git("rev-parse", "HEAD^{tree}")
        (logs / "green-tree").write_text(f"{tree}\n")
        untracked = self.repo / "untracked-fix.kt"
        untracked.write_text("new source\n")

        mismatch = self.run_gate("verify-tree")
        self.assertNotEqual(mismatch.returncode, 0)
        self.assertIn("does not match a passing tip", mismatch.stderr)

        untracked.unlink()
        match = self.run_gate("verify-tree")
        self.assertEqual(match.returncode, 0, match.stderr)
        self.assertIn("Committed and working trees match", match.stdout)

    def test_marker_scan_finds_intermediate_marker_removed_later(self):
        toolroot = self.root / "marker-test"
        work = toolroot / ".work" / "rebase-metrolist"
        work.mkdir(parents=True)
        (toolroot / "scripts").mkdir()
        (toolroot / "patches").mkdir()
        shutil.copy2(
            SCRIPT.with_name("rebase-series.sh"),
            toolroot / "scripts" / "rebase-series.sh",
        )

        def git_at(*args):
            return subprocess.check_output(
                ["git", *args], cwd=work, text=True
            ).strip()

        git_at("init", "-q")
        git_at("config", "user.name", "Gate Test")
        git_at("config", "user.email", "gate-test@example.invalid")
        source = work / "source.txt"
        source.write_text("clean\n")
        git_at("add", "source.txt")
        git_at("commit", "-q", "-m", "upstream")
        pin = git_at("rev-parse", "HEAD")
        (toolroot / "Justfile").write_text(
            f'metrolist_pin := "{pin}"\n'
            'metrolist_remote := "https://example.invalid/metrolist.git"\n'
        )
        (work / ".git" / "neonpolis-replay").write_text(
            f"old_pin={pin}\nnew_pin={pin}\nnext=3\nphase=applied\n"
        )

        source.write_text("<<<<<<< conflict\n")
        git_at("commit", "-qam", "introduce marker")
        source.write_text("clean again\n")
        git_at("commit", "-qam", "remove marker")

        scan = subprocess.run(
            [
                str(toolroot / "scripts" / "rebase-series.sh"),
                "markers",
                "metrolist",
            ],
            capture_output=True,
            text=True,
        )
        self.assertNotEqual(scan.returncode, 0)
        self.assertIn("conflict markers in replayed commit", scan.stderr)
        self.assertIn("introduce marker", scan.stderr)


if __name__ == "__main__":
    unittest.main()
