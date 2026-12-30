"""Local build gates for rebase-series.sh. Only the scratch clone changes HEAD."""

import hashlib
import json
import os
import platform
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
bounds = [
    "--max-workers=1",
    "-Dorg.gradle.jvmargs=-Xmx8g",
    "-Dkotlin.daemon.jvmargs=-Xmx6g",
    "--console=plain",
]
compile_tasks = [
    ":shared:compileKotlinDesktop",
    ":desktopApp:compileKotlinJvm",
    ":shared:compileKotlinWasmJs",
    ":webApp:compileKotlinWasmJs",
    ":proxy:compileKotlin",
]
full_tasks = compile_tasks + [":proxy:test", ":shared:desktopTest"]


def fingerprint(*values):
    return hashlib.sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()


def environment():
    home = Path(os.environ.get("GRADLE_USER_HOME", Path.home() / ".gradle"))
    files = [
        Path(__file__),
        home / "gradle.properties",
        home / "init.gradle",
        home / "init.gradle.kts",
        *sorted((home / "init.d").glob("*.gradle*")),
    ]
    java = Path(os.environ.get("JAVA_HOME", "")) / "bin/java"
    version = subprocess.check_output(
        [str(java) if java.is_file() else "java", "-version"], stderr=subprocess.STDOUT
    )
    return fingerprint(
        platform.system(),
        platform.machine(),
        version.hex(),
        bounds,
        full_tasks,
        {str(f): hashlib.sha256(f.read_bytes()).hexdigest() for f in files if f.is_file()},
        {
            k: v
            for k, v in os.environ.items()
            if k.startswith(("GRADLE_", "JAVA_", "ORG_GRADLE_", "KOTLIN_", "JDK_"))
        },
    )


def record(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(value + "\n")
    tmp.replace(path)


def matches(path, value):
    return path.is_file() and path.read_text().strip() == value


def git(*args, cwd=source, data=None):
    return subprocess.check_output(["git", *args], cwd=cwd, input=data).decode().strip()


def series(base, end):
    span = f"{base}..{end}"
    commits = git("rev-list", "--reverse", span).splitlines()
    # Zero-context IDs ignore moved context and preserve source whitespace.
    diff = subprocess.check_output(
        [
            "git",
            "log",
            "--reverse",
            "--format=medium",
            "--binary",
            "-p",
            "-U0",
            "--no-color",
            "--no-ext-diff",
            span,
        ],
        cwd=source,
    )
    patch_ids = git("patch-id", "--verbatim", data=diff).splitlines()
    ids = {sha: key for key, sha in (line.split() for line in patch_ids)}
    return commits, ids


def changed():
    old, before = series(pin, "refs/rebase/old")
    new, after = series(tip, "HEAD")
    if len(old) != len(new):
        print(f"Count changed from {len(old)} to {len(new)}. Checking all.")
        return list(enumerate(new, 1))
    return [
        (i, b)
        for i, (a, b) in enumerate(zip(old, new), 1)
        if a not in before or b not in after or before[a] != after[b]
    ]


def checkout(sha):
    if not scratch.exists():
        git("clone", "-q", "--no-checkout", str(source), str(scratch))
    elif not (scratch / ".git").is_dir() or git("remote", "get-url", "origin", cwd=scratch) != str(
        source
    ):
        sys.exit(f"Unexpected gate directory: {scratch}")
    elif git("status", "--porcelain", "--ignore-submodules=none", cwd=scratch):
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
        git(*config, "submodule", "update", "-q", "--init", "--", "metroproto", cwd=scratch)
        if not any((scratch / "metroproto").glob("*.proto")):
            sys.exit("Missing metroproto sources")


def warnings(log):
    pattern = (
        r"^w: (?:file://)?(?:.*?/)?"
        r"((?:shared|desktopApp|webApp|proxy)/.*?)"
        r":[0-9:]+ "
    )
    lines = log.read_text(errors="replace").splitlines()
    result = Counter()
    for i, line in enumerate(lines):
        if line.startswith("w: "):
            result[re.sub(pattern, r"\1 ", line)] += 1
        elif "in kotlin > compiler:warning)" in line:
            details = []
            for part in lines[i + 1 : i + 32]:
                if not part.startswith(" "):
                    break
                if part.strip().startswith("Location:"):
                    path = re.sub(r"^.*?/(shared|desktopApp|webApp|proxy)/", r"\1/", part)
                    details.append(re.sub(r"(:\d+)+$", "", path.strip()))
                    break
                details.append(part.strip())
            if not details:
                sys.exit(f"Incomplete warning in {log} at line {i + 1}")
            result[" ".join([line, *details])] += 1
    return result


def build(root, name, tasks):
    # Reusing configuration hides plugin warnings from one side of the comparison.
    if name in ("baseline", "tip"):
        tasks = ["--no-configuration-cache", *tasks]
    log = logs / f"{name}.log"
    failure = logs / f"{name}.compiler-failure"
    tree = working_tree() if root == source else git("rev-parse", "HEAD^{tree}", cwd=root)
    key = fingerprint(tree, tasks, environment())
    if matches(failure, key) and log.exists():
        sys.exit(f"Unchanged compiler failure. Fix the source before retrying. See {log}")
    failure.unlink(missing_ok=True)
    started = time.monotonic()
    with log.open("w") as out:
        result = subprocess.run(
            ["./gradlew", *bounds, *tasks],
            cwd=root,
            stdout=out,
            stderr=subprocess.STDOUT,
            check=False,
        )
    elapsed = time.monotonic() - started
    count = sum(warnings(log).values())
    timing_log = logs / "timings.tsv"
    if not timing_log.exists() or timing_log.stat().st_size == 0:
        timing_log.write_text("gate\tseconds\texit_code\ttasks\n")
    with timing_log.open("a") as report:
        report.write(f"{name}\t{elapsed:.1f}\t{result.returncode}\t{' '.join(tasks)}\n")
    if result.returncode:
        lines = log.read_text(errors="replace").splitlines()
        if any(
            "in kotlin > compiler:error)" in line or line.startswith("e: file:") for line in lines
        ):
            record(failure, key)
        errors = []
        for i, line in enumerate(lines):
            if line.endswith(" FAILED") or re.search(r"^e: |: error: |offline mode", line):
                errors.append(line)
            if "in kotlin > compiler:error)" in line:
                errors.extend(lines[i : i + 6])
        print("\n".join(list(dict.fromkeys(errors or lines[-12:]))[:24])[:3200], file=sys.stderr)
    print(
        f"{name}: {'passed' if not result.returncode else 'failed'} "
        f"in {elapsed:.1f}s, {count} warning lines; log {log}",
        flush=True,
    )
    return result.returncode, count


def patch_gate(env):
    plan = changed()
    done = 0
    for i, sha in plan:
        passed = logs / f"{sha}.passed"
        modules = git("ls-tree", "--name-only", sha).splitlines()
        tasks = [compile_tasks[0]]
        if "desktopApp" in modules:
            tasks.append(compile_tasks[1])
        if "webApp" in modules:
            tasks.extend(compile_tasks[2:4])
        if "proxy" in modules:
            tasks.append(compile_tasks[4])
        signature = fingerprint(env, sha, tasks)
        if passed.exists() and passed.read_text().splitlines()[:1] == [signature]:
            continue
        if action == "proof":
            sys.exit(f"Missing offline verification for patch {i} ({sha})")
        checkout(sha)
        if action == "warm" and build(scratch, f"warm-{i}", tasks)[0]:
            sys.exit("Online build failed")
        started = time.monotonic()
        code, count = build(scratch, f"patch-{i}", ["--offline", *tasks])
        elapsed = time.monotonic() - started
        row = f"{i} {sha} {code} {count} {elapsed:.1f}s {git('show', '-s', '--format=%s', sha)}\n"
        with (logs / "patches.log").open("a") as report:
            report.write(row)
        if code:
            sys.exit(f"Stopped at {row.strip()}")
        record(passed, signature + "\n" + row.rstrip())
        done += 1
        if action == "warm":
            print("Offline check passed. Resume with scripts/rebase-series.sh patches metrolist")
            return
    print(
        f"Changed patches: {len(plan)}; passed: {done} built, "
        f"{len(plan) - done} reused. Details: {logs / 'patches.log'}"
    )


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
        if not line:
            continue
        count, warning = line.split("\t", 1)
        prior[warning] = int(count)
    added = current - prior
    if added:
        print("New warning lines since baseline:", file=sys.stderr)
        for warning, count in sorted(added.items())[:10]:
            print(f"{count}\t{warning}", file=sys.stderr)
        sys.exit("Tip gate introduced warnings; see the tip log")
    removed = prior - current
    print(
        f"Warnings: baseline {sum(prior.values())}, "
        f"tip {sum(current.values())}, "
        f"new 0, removed {sum(removed.values())}"
    )


def working_tree():
    descriptor, index = tempfile.mkstemp(prefix="rebase-gate-index-")
    os.close(descriptor)
    os.unlink(index)
    env = os.environ.copy()
    env["GIT_INDEX_FILE"] = index
    try:
        subprocess.run(
            ["git", "read-tree", "HEAD"], cwd=source, env=env, check=True, stdout=subprocess.DEVNULL
        )
        subprocess.run(
            ["git", "add", "-A"], cwd=source, env=env, check=True, stdout=subprocess.DEVNULL
        )
        return subprocess.check_output(
            ["git", "write-tree"], cwd=source, env=env, text=True
        ).strip()
    finally:
        Path(index).unlink(missing_ok=True)


def complete_inventory(log):
    # Gradle omits Kotlin diagnostics for cached and up-to-date tasks.
    text = log.read_text(errors="replace")
    return not re.search(
        r"^> Task :\S+:compile\S*Kotlin\S* (FROM-CACHE|UP-TO-DATE|SKIPPED)$", text, re.MULTILINE
    )


def main():
    if action == "changed":
        plan = changed()
        detail = logs / "changed-patches.txt"
        detail.write_text(
            "".join(
                f"{i:03} {sha[:12]} {git('show', '-s', '--format=%s', sha)}\n" for i, sha in plan
            )
        )
        total = git("rev-list", "--count", tip + "..HEAD")
        print(f"Changed patches: {len(plan)} of {total}. Details: {detail}")
    elif action in ("patches", "warm"):
        patch_gate(environment())
    elif action == "verify-tree":
        if not green.exists():
            sys.exit("No passing tip tree recorded. Run the tip gate first.")
        expected = green.read_text().strip()
        committed = git("rev-parse", "HEAD^{tree}")
        working = working_tree()
        if expected != committed or expected != working:
            sys.exit("Folded HEAD does not match a passing tip. Inspect differences before export.")
        print(f"Committed and working trees match passing tip {expected}")
    elif action in ("baseline", "tip", "compile", "proof"):
        if git("status", "--porcelain", "--ignore-submodules=none", "--", "metroproto"):
            sys.exit("metroproto differs from its gitlink. Restore the recorded checkout.")
        env = environment()
        old = git("rev-parse", "refs/rebase/old^{tree}")
        baseline = logs / "baseline-warnings.tsv"
        inventory = logs.parent / (fingerprint(env, old) + ".warnings")
        if action == "baseline":
            if not inventory.exists():
                checkout(git("rev-parse", "refs/rebase/old"))
                code, _ = build(scratch, action, ["--rerun-tasks", *full_tasks])
                if code:
                    sys.exit(code)
                if not complete_inventory(logs / "baseline.log"):
                    sys.exit("Incomplete compiler warning baseline")
                save_warnings("baseline", warnings(logs / "baseline.log"))
                record(inventory, baseline.read_text().rstrip("\n"))
            baseline.write_bytes(inventory.read_bytes())
            print(f"Baseline inventory: {inventory}")
            return
        tree = working_tree()
        if action == "compile":
            sys.exit(build(source, action, ["--continue", *compile_tasks])[0])
        if (
            not inventory.exists()
            or not baseline.exists()
            or baseline.read_bytes() != inventory.read_bytes()
        ):
            sys.exit("Run baseline first for this environment")
        key = fingerprint(env, tree, old, baseline.read_text())
        proof = logs / "tip.passed"
        if action == "proof":
            if (
                not matches(proof, key)
                or not matches(green, tree)
                or tree != git("rev-parse", "HEAD^{tree}")
            ):
                sys.exit("Missing passing tip evidence for this tree and environment")
            patch_gate(env)
            return
        if matches(proof, key) and matches(green, tree):
            print(f"Reusing passing tip {tree}")
            return
        green.unlink(missing_ok=True)
        proof.unlink(missing_ok=True)
        code, _ = build(source, action, ["--continue", "--rerun-tasks", *full_tasks])
        if code:
            sys.exit(code)
        if not complete_inventory(logs / "tip.log"):
            sys.exit("Incomplete tip compiler diagnostics")
        counts = warnings(logs / "tip.log")
        warning_delta(counts)
        if tree != working_tree():
            sys.exit("Inputs changed during the build")
        save_warnings("tip", counts)
        # Only a full compile provides the inventory for a future rebase.
        executed = set(re.findall(r"^> Task (:\S+)$", (logs / "tip.log").read_text(), re.MULTILINE))
        if (
            set(compile_tasks + [":proxy:compileTestKotlin", ":shared:compileTestKotlinDesktop"])
            <= executed
        ):
            record(
                logs.parent / (fingerprint(env, tree) + ".warnings"),
                (logs / "tip-warnings.tsv").read_text().rstrip("\n"),
            )
        record(green, tree)
        record(proof, key)
    else:
        sys.exit("Unknown gate " + action)


if __name__ == "__main__":
    main()
