"""Collect the dated figures used by the state video from git and the npm registry.

Usage: python3 collect_state.py <bare or normal clone of evmts/krome> <out.json>
The clone needs refs/pull/*/head fetched as refs/pull/*/head. No names or email
addresses are written, only counts.
"""
import collections
import datetime
import json
import re
import subprocess
import sys
import urllib.request

repo, out = sys.argv[1:3]


def git(*args):
    return subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True, text=True).stdout


def merged(ref):
    return subprocess.run(["git", "-C", repo, "merge-base", "--is-ancestor", ref, "main"]).returncode == 0


def package(name):
    with urllib.request.urlopen(f"https://registry.npmjs.org/{name}", timeout=60) as response:
        data = json.load(response)
    latest = data["dist-tags"]["latest"]
    return {
        "name": name,
        "description": data.get("description"),
        "repository": (data.get("repository") or {}).get("url"),
        "first_published": data["time"]["created"][:10],
        "versions": len(data["versions"]),
        "latest": latest,
        "latest_published": data["time"][latest][:10],
    }


dates = git("log", "main", "--format=%as").split()
pulls = git("for-each-ref", "refs/pull", "--format=%(refname)").split()
ordered = sorted(dates)
gaps = [(datetime.date.fromisoformat(b) - datetime.date.fromisoformat(a), a, b) for a, b in zip(ordered, ordered[1:])]
gap = max(gaps)
TESTS = re.compile(r"\.(test|spec|bench|e2e|pw)\.ts$|\.t\.sol$")


def test_files(date):
    """Test and benchmark files on main after the last commit authored on a date."""
    commit = git("log", "main", "--format=%H %as").split("\n")
    sha = next(line.split()[0] for line in commit if line.endswith(date))
    return sum(bool(TESTS.search(name)) for name in git("ls-tree", "-r", "--name-only", sha).splitlines())


state = {
    "observed": datetime.datetime.now(datetime.timezone.utc).date().isoformat(),
    "head": git("rev-parse", "main").strip(),
    "head_date": git("log", "-1", "--format=%as", "main").strip(),
    "commits": len(dates),
    "commit_dates": ordered,
    "commits_by_month": dict(sorted(collections.Counter(d[:7] for d in dates).items())),
    "longest_gap": {"days": gap[0].days, "from": gap[1], "to": gap[2]},
    "test_files": {"before_gap": test_files(gap[1]), "head": test_files(ordered[-1])},
    "commits_per_author_name": sorted((int(line.split()[0]) for line in git("shortlog", "-sn", "main").splitlines()), reverse=True),
    "pull_refs": len(pulls),
    "pull_refs_contained_in_main": sum(merged(ref) for ref in pulls),
    "tags": len(git("tag").split()),
    "npm": [package(n) for n in ("krome", "create-tauri-app", "create-eth", "create-wagmi", "tevm")],
    "unavailable": ["GitHub stars", "GitHub forks", "open issues", "copies made with degit", "apps built with Krome", "hosted CI status"],
}
with open(out, "w") as handle:
    json.dump(state, handle, indent=1)
    handle.write("\n")
