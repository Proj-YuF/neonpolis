"""Advance one reviewed Metrolist replay until it needs a decision."""

import argparse
import fcntl
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
work = root / ".work"
repo = work / "rebase-metrolist"
state = repo / ".git/neonpolis-replay"
series = root / "scripts/rebase-series.sh"
manifest = work / "run-metrolist.json"
journal = work / "run-metrolist.jsonl"


def git(*args, cwd=root):
    return subprocess.check_output(["git", *args], cwd=cwd, text=True).strip()


def snapshot():
    digest = hashlib.sha256()
    for path in sorted((root / "patches").glob("*.patch")):
        digest.update(path.name.encode() + b"\0" + path.read_bytes())
    return {
        "pin_file": hashlib.sha256((root / "Justfile").read_bytes()).hexdigest(),
        "head": git("rev-parse", "HEAD"),
        "patches": digest.hexdigest(),
        "branch": git("branch", "--show-current"),
    }


def event(**data):
    with journal.open("a") as out:
        print(json.dumps(dict(time=time.time(), **data)), file=out)


def stage(name, *args, conflict=False):
    log = work / f"stage-{name}.log"
    start = time.monotonic()
    with log.open("w") as out:
        result = subprocess.run(
            [series, name, "metrolist", *args],
            cwd=root,
            stdout=out,
            stderr=subprocess.STDOUT,
            check=False,
        )
    elapsed = round(time.monotonic() - start, 2)
    event(stage=name, seconds=elapsed, code=result.returncode)
    lines = log.read_text(errors="replace").splitlines()
    if result.returncode:
        if conflict and result.returncode == 3:
            return False
        print("\n".join(lines[-24:])[-3200:], file=sys.stderr)
        sys.exit(f"STOP {name} ({elapsed}s) — {log}")
    print(f"PASS {name} ({elapsed}s) " + (lines[-1][:160] if lines else ""), flush=True)
    return True


def mechanical_resolution(path):
    # Only independent additions. Deletions, aliases and name collisions need review.
    if not path.endswith(".kt") or (repo / path).is_symlink():
        return False
    versions = [
        subprocess.check_output(["git", "show", f":{i}:{path}"], cwd=repo).decode()
        for i in (1, 2, 3)
    ]
    if any("\r" in v for v in versions):
        return False
    base_text, current, incoming = versions
    if (
        base_text.endswith("\n\n")
        and current == base_text.rstrip("\n") + "\n"
        and incoming.endswith("\n")
    ):
        (repo / path).write_text(incoming.rstrip("\n") + "\n")
        git("add", "--", path, cwd=repo)
        return "carry EOF cleanup across later edit"
    # Restrict matching to a contiguous block directly after the package.
    # A line starting with "import" inside a raw string is ordinary data.
    header = re.compile(r"\Apackage [\w.]+\n\n((?:import [\w.]+\n)+)")
    matches = [header.match(v) for v in versions]
    if not all(matches):
        return False
    groups = [set(m[1].splitlines()) for m in matches]
    base, ours, theirs = groups
    merged = ours | theirs
    if not base <= ours & theirs or not merged:
        return False
    if any(not re.fullmatch(r"import [\w.]+", line) for line in merged):
        return False
    if len({line.split(".")[-1] for line in merged}) != len(merged):
        return False
    stripped = [v[: m.start(1)] + v[m.end(1) :] for m, v in zip(matches, versions)]
    if len(set(stripped)) != 1 or re.search(r"^import ", stripped[0], re.MULTILINE):
        return False
    block = "\n".join(sorted(merged, key=lambda s: (s.startswith("import kotlin."), s)))
    text = current[: matches[1].start(1)] + block + "\n" + current[matches[1].end(1) :]
    (repo / path).write_text(text)
    git("add", "--", path, cwd=repo)
    return "independent import additions"


def conflicts(index, fresh):
    paths = (
        subprocess.check_output(["git", "diff", "--name-only", "-z", "--diff-filter=U"], cwd=repo)
        .decode()
        .split("\0")[:-1]
    )
    for path in paths:
        stages = git("ls-files", "-u", "--", path, cwd=repo).splitlines()
        if fresh and len(stages) == 3 and all(s.startswith("100644 ") for s in stages):
            reason = mechanical_resolution(path)
            if reason:
                event(patch=index, file=path, resolution=reason)
                continue
        event(patch=index, file=path, resolution="manual review")
        print(f"PATCH {index} {path}")
    if git("ls-files", "-u", cwd=repo):
        detail = work / "conflict.diff"
        with detail.open("w") as out:
            subprocess.run(["git", "diff", "--cc", "-U3"], cwd=repo, stdout=out, check=True)
        sys.exit(f"Resolve and stage in {repo}. Details: {detail}. Then run with --resume.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--tip", help="approved full upstream SHA")
    mode.add_argument("--resume", action="store_true")
    mode.add_argument("--check", action="store_true", help="discover and classify only")
    mode.add_argument("--validate", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument(
        "--fast-only",
        action="store_true",
        help="pause before Gradle, resume on this checkout later",
    )
    parser.add_argument(
        "--no-gradle",
        action="store_true",
        help="replay and export without Gradle; CI verify gates the result",
    )
    parser.add_argument(
        "--cap",
        type=int,
        default=24,
        help="most upstream commits one --check target may advance (default 24)",
    )
    args = parser.parse_args()
    if args.cap < 1:
        parser.error("--cap must be at least 1")
    if args.fast_only and args.no_gradle:
        parser.error("--fast-only and --no-gradle exclude each other")
    if args.no_gradle and not (args.tip or args.resume):
        parser.error("--no-gradle needs --tip or --resume")
    work.mkdir(exist_ok=True)
    if not args.validate:
        lock = (work / "pipeline.lock").open("a")
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit("Another rebase run holds the lock")
    stage("check-pins")
    if args.check:
        justfile = (root / "Justfile").read_text()
        remote = re.search(r'^metrolist_remote := "(.+)"', justfile, re.MULTILINE)[1]
        pin = re.search(r'^metrolist_pin := "([0-9a-f]{40})"$', justfile, re.MULTILINE)[1]
        tip = git(
            "ls-remote", "--exit-code", os.getenv("METROLIST_REMOTE", remote), "refs/heads/main"
        ).split()[0]
        print(tip)
        if tip == pin:
            (work / "review.json").write_text(json.dumps(dict(snapshot(), tip=tip)))
            print(f"state=current pin={pin} target={pin} drift=0 remaining=0")
            return
        stage("classify", tip)
        upstream = work / "upstream-metrolist"
        commits = git("rev-list", "--reverse", f"{pin}..{tip}", cwd=upstream).splitlines()
        drift = len(commits)
        advance = min(args.cap, drift)
        target = commits[advance - 1]
        (work / "review.json").write_text(json.dumps(dict(snapshot(), tip=target)))
        print("\n".join((work / "stage-classify.log").read_text().splitlines()[:12]))
        print(
            f"state=drift pin={pin} target={target} "
            f"drift={drift} advance={advance} remaining={drift - advance}"
        )
        sys.exit(3)
    if git("status", "--porcelain", "--", "patches", "Justfile", "README.md"):
        sys.exit("Export destinations have local changes")
    if (
        not args.fast_only
        and not args.no_gradle
        and not args.validate
        and (not shutil.which("java") or not shutil.which("javac"))
    ):
        sys.exit("Set PATH to the project JDK before starting")
    if args.tip:
        if not re.fullmatch("[0-9a-f]{40}", args.tip):
            sys.exit("Expected the reviewed full SHA")
        if repo.exists():
            sys.exit("Replay exists. Inspect before resuming or archiving it.")
        review = work / "review.json"
        if not review.exists() or json.loads(review.read_text()) != dict(snapshot(), tip=args.tip):
            stage("classify", args.tip)
        manifest.write_text(json.dumps(dict(snapshot(), tip=args.tip)))
        event(start=args.tip, status=git("status", "--short"))
        stage("rebase", args.tip, conflict=True)
    if not manifest.exists() or not state.exists():
        sys.exit("Missing replay state or run manifest")
    run = json.loads(manifest.read_text())
    fresh = bool(args.tip)
    while True:
        replay = dict(line.split("=", 1) for line in state.read_text().splitlines())
        if run != dict(snapshot(), tip=replay["new_pin"]):
            sys.exit("Branch, HEAD, patches or target changed since replay")
        if replay["phase"] == "applied":
            break
        if args.validate or not (repo / ".git/rebase-apply").exists():
            sys.exit("Interrupted replay without pending git am. Inspect before recovery.")
        conflicts(replay["next"], fresh)
        event(patch=replay["next"], staged=git("diff", "--cached", "--name-only", cwd=repo))
        stage("continue", conflict=True)
        fresh = True
    if git("rev-list", "--merges", run["tip"] + "..HEAD", cwd=repo):
        sys.exit("Replay must be a linear series")
    subprocess.run(["git", "merge-base", "--is-ancestor", run["tip"], "HEAD"], cwd=repo, check=True)
    if args.validate:
        if (repo / ".git/verified-fold-tree").exists():
            sys.exit("Run --resume to validate the pending fold")
        return
    count = int(git("rev-list", "--count", run["tip"] + "..HEAD", cwd=repo))
    if count != len(list((root / "patches").glob("*.patch"))):
        sys.exit("Count changed. Inspect absorbed patches before continuing with the manual gates.")
    stage("fast")
    if args.fast_only:
        print("Paused before Gradle. Resume to verify and export.")
        return
    if args.no_gradle:
        stage("export", "--no-gradle")
        event(
            exported=git("rev-parse", "HEAD^{tree}", cwd=repo),
            gradle="skipped, CI verify required",
        )
        print(
            "Exported without Gradle. CI verify must pass before merge. "
            f"Journal: {journal}"
        )
        return
    pending_fold = repo / ".git/verified-fold-tree"
    if pending_fold.exists():
        expected = pending_fold.read_text().strip()
        if (
            git("status", "--porcelain", cwd=repo)
            or git("rev-parse", "HEAD^{tree}", cwd=repo) != expected
        ):
            sys.exit(f"Fold incomplete. Compare with verified tree {expected} before rebuilding")
        pending_fold.unlink()
    stage("baseline")
    stage("tip")
    if git("status", "--porcelain", cwd=repo):
        green = work / "gates-metrolist" / run["tip"] / "green-tree"
        pending_fold.write_bytes(green.read_bytes())
        sys.exit("Fold the verified fixes into their introducing commits, then --resume")
    stage("verify-tree")
    stage("patches")
    stage("export")
    event(exported=git("rev-parse", "HEAD^{tree}", cwd=repo))
    print(f"Export verified. Review changes before committing. Journal: {journal}")


if __name__ == "__main__":
    main()
