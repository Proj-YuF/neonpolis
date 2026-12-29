"""Local build gates for rebase-series.sh. Only the scratch clone changes HEAD."""

import hashlib
import os
import re
import subprocess
import sys
import tempfile
import time
from collections import Counter
from pathlib import Path

action, source, pin, tip = sys.argv[1:]
source = Path(source)
scratch = source.with_name("gate-metrolist")
logs = source.with_name("gates-metrolist") / tip
logs.mkdir(parents=True, exist_ok=True)
green = logs / "green-tree"
bounds = ["--max-workers=1", "-Dorg.gradle.jvmargs=-Xmx8g",
          "-Dkotlin.daemon.jvmargs=-Xmx6g", "--console=plain"]
compile_tasks = [":shared:compileKotlinDesktop", ":desktopApp:compileKotlinJvm",
                 ":shared:compileKotlinWasmJs", ":webApp:compileKotlinWasmJs",
                 ":proxy:compileKotlin"]
full_tasks = compile_tasks + [":proxy:test", ":shared:desktopTest"]
gate_version = "1"


def git(*args, cwd=source, data=None):
    return subprocess.check_output(["git", *args], cwd=cwd, input=data).decode().strip()


def series(base, end):
    span = f"{base}..{end}"
    commits = git("rev-list", "--reverse", span).splitlines()
    # Zero-context IDs ignore moved context and preserve source whitespace.
    diff = subprocess.check_output(
        ["git", "log", "--reverse", "--format=medium", "--binary", "-p",
         "-U0", "--no-color", "--no-ext-diff", span], cwd=source)
    patch_ids = git("patch-id", "--verbatim", data=diff).splitlines()
    ids = {sha: key for key, sha in
           (line.split() for line in patch_ids)}
    return commits, ids


def changed():
    old, before = series(pin, "refs/rebase/old")
    new, after = series(tip, "HEAD")
    if len(old) != len(new):
        print(f"Count changed from {len(old)} to {len(new)}. Checking all.")
        return list(enumerate(new, 1))
    return [(i, b) for i, (a, b) in enumerate(zip(old, new), 1)
            if a not in before or b not in after or before[a] != after[b]]


def checkout(sha):
    if not scratch.exists():
        git("clone", "-q", "--no-checkout", str(source), str(scratch))
    elif (
        not (scratch / ".git").is_dir()
        or git("remote", "get-url", "origin", cwd=scratch) != str(source)
    ):
        sys.exit(f"Unexpected gate directory: {scratch}")
    elif git("status", "--porcelain", "--ignore-submodules=dirty", cwd=scratch):
        sys.exit(f"Inspect local changes in {scratch} before continuing")
    git("fetch", "-q", "origin", sha, cwd=scratch)
    git("checkout", "-q", "--detach", sha, cwd=scratch)
    if git("ls-tree", sha, "metroproto", cwd=scratch).startswith("160000 "):
        git("submodule", "sync", "--", "metroproto", cwd=scratch)
        config = []
        if os.environ.get("METROPROTO_REMOTE"):
            git(
                "config",
                "submodule.metroproto.url",
                os.environ["METROPROTO_REMOTE"],
                cwd=scratch,
            )
            config = ["-c", "protocol.file.allow=always"]
        git(
            *config, "submodule", "update", "-q", "--init", "--",
            "metroproto", cwd=scratch
        )
        if not any((scratch / "metroproto").glob("*.proto")):
            sys.exit("Missing metroproto sources")


def warnings(log):
    pattern = (
        r"^w: (?:file://)?(?:.*?/)?"
        r"((?:shared|desktopApp|webApp|proxy)/.*?)"
        r":[0-9:]+ "
    )
    return Counter(
        re.sub(pattern, r"\1 ", line)
        for line in log.read_text(errors="replace").splitlines()
        if line.startswith("w: ")
    )


def build(root, name, tasks):
    log = logs / f"{name}.log"
    started = time.monotonic()
    with log.open("w") as out:
        result = subprocess.run(["./gradlew", *bounds, *tasks], cwd=root,
                                stdout=out, stderr=subprocess.STDOUT)
    elapsed = time.monotonic() - started
    count = sum(warnings(log).values())
    timing_log = logs / "timings.tsv"
    if not timing_log.exists() or timing_log.stat().st_size == 0:
        timing_log.write_text("gate\tseconds\texit_code\ttasks\n")
    with timing_log.open("a") as report:
        report.write(f"{name}\t{elapsed:.1f}\t{result.returncode}\t"
                     f"{' '.join(tasks)}\n")
    if result.returncode:
        lines = log.read_text(errors="replace").splitlines()
        task = next((line for line in lines if line.endswith(" FAILED")), None)
        detail = next((line for line in lines if re.search(
            r"^e: |: error: |offline mode", line)), None)
        errors = [line for line in (task, detail) if line]
        print(
            "\n".join(dict.fromkeys(errors or lines[-12:])), file=sys.stderr)
    print(f"{name}: {'passed' if not result.returncode else 'failed'} "
          f"in {elapsed:.1f}s, {count} warning lines; log {log}", flush=True)
    return result.returncode, count


def patch_gate():
    plan = changed()
    done = 0
    for i, sha in plan:
        passed = logs / f"{sha}.passed"
        checkout(sha)
        modules = git("ls-tree", "--name-only", sha, cwd=scratch).splitlines()
        tasks = [compile_tasks[0]]
        if "desktopApp" in modules:
            tasks.append(compile_tasks[1])
        if "webApp" in modules:
            tasks.extend(compile_tasks[2:4])
        if "proxy" in modules:
            tasks.append(compile_tasks[4])
        signature = hashlib.sha256(
            "\n".join([gate_version, sys.platform, *bounds, *tasks]).encode()
        ).hexdigest()
        if passed.exists() and passed.read_text().splitlines()[:1] == [signature]:
            continue
        if action == "warm" and build(scratch, f"warm-{i}", tasks)[0]:
            sys.exit("Online build failed")
        started = time.monotonic()
        code, count = build(scratch, f"patch-{i}", ["--offline", *tasks])
        elapsed = time.monotonic() - started
        row = (f"{i} {sha} {code} {count} {elapsed:.1f}s "
               f"{git('show', '-s', '--format=%s', sha)}\n")
        with (logs / "patches.log").open("a") as report:
            report.write(row)
        if code:
            sys.exit(f"Stopped at {row.strip()}")
        passed.write_text(f"{signature}\n{row}")
        done += 1
        if action == "warm":
            print("Offline check passed. Resume with "
                  "scripts/rebase-series.sh patches metrolist")
            return
    print(f"Changed patches: {len(plan)}; passed: {done} built, "
          f"{len(plan)-done} reused. Details: {logs / 'patches.log'}")


def save_warnings(name, counts):
    path = logs / f"{name}-warnings.tsv"
    with path.open("w") as report:
        for warning, count in sorted(counts.items()):
            report.write(f"{count}\t{warning}\n")
    return path


def warning_delta(current):
    baseline = logs / "baseline-warnings.tsv"
    if not baseline.exists():
        sys.exit(f"Run baseline first; warning baseline missing: {baseline}")
    prior = Counter()
    for line in baseline.read_text().splitlines():
        count, warning = line.split("\t", 1)
        prior[warning] = int(count)
    added = current - prior
    if added:
        print("New warning lines since baseline:", file=sys.stderr)
        for warning, count in sorted(added.items()):
            print(f"{count}\t{warning}", file=sys.stderr)
        sys.exit("Tip gate introduced warnings; see the tip log")
    removed = prior - current
    print(f"Warnings: baseline {sum(prior.values())}, "
          f"tip {sum(current.values())}, "
          f"new 0, removed {sum(removed.values())}")


def working_tree():
    descriptor, index = tempfile.mkstemp(prefix="rebase-gate-index-")
    os.close(descriptor)
    os.unlink(index)
    env = os.environ.copy()
    env["GIT_INDEX_FILE"] = index
    try:
        subprocess.run(
            ["git", "read-tree", "HEAD"], cwd=source, env=env, check=True,
            stdout=subprocess.DEVNULL
        )
        subprocess.run(
            ["git", "add", "-A"], cwd=source, env=env, check=True,
            stdout=subprocess.DEVNULL
        )
        return subprocess.check_output(
            ["git", "write-tree"], cwd=source, env=env, text=True
        ).strip()
    finally:
        Path(index).unlink(missing_ok=True)


def main():
    if action == "changed":
        plan = changed()
        detail = logs / "changed-patches.txt"
        detail.write_text("".join(
            f"{i:03} {sha[:12]} {git('show', '-s', '--format=%s', sha)}\n"
            for i, sha in plan))
        total = git("rev-list", "--count", tip + "..HEAD")
        print(f"Changed patches: {len(plan)} of {total}. Details: {detail}")
    elif action in ("patches", "warm"):
        patch_gate()
    elif action == "verify-tree":
        if not green.exists():
            sys.exit("No passing tip tree recorded. Run the tip gate first.")
        expected = green.read_text().strip()
        committed = git("rev-parse", "HEAD^{tree}")
        working = working_tree()
        if expected != committed or expected != working:
            sys.exit(
                "Folded HEAD does not match a passing tip. "
                "Inspect differences before export."
            )
        print(f"Committed and working trees match passing tip {expected}")
    else:
        root = source
        tasks = full_tasks
        if action == "baseline":
            checkout(git("rev-parse", "refs/rebase/old"))
            root = scratch
        elif action == "compile":
            tasks = ["--continue", *compile_tasks]
        else:
            green.unlink(missing_ok=True)
            tree = working_tree()
        if action == "baseline":
            logs.mkdir(parents=True, exist_ok=True)
            (logs / "timings.tsv").write_text("")
        code, count = build(root, action, tasks)
        if code:
            sys.exit(code)
        counts = warnings(logs / f"{action}.log")
        if action == "baseline":
            path = save_warnings("baseline", counts)
            print(f"Baseline warning inventory: {path}")
        if action == "tip":
            warning_delta(counts)
            if tree != working_tree():
                sys.exit("Tracked inputs changed during the build")
            green.write_text(tree + "\n")


try:
    main()
except subprocess.CalledProcessError as error:
    sys.exit(error.returncode)
