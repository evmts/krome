"""State: what public evidence says about Krome on the day it was collected."""
import datetime

from kit import *

D = data("state")
CHECKS = data("project_checks")
NPM = {p["name"]: p for p in D["npm"]}
DAY = datetime.date.fromisoformat
FIRST, LAST = DAY("2025-02-01"), DAY("2026-12-31")
GAP = D["longest_gap"]


def nice(iso, year=True):
    d = DAY(iso)
    return f"{d.day} {d:%b}" + (f" {d.year}" if year else "")


def day_x(iso):
    return 88 + (DAY(iso) - FIRST).days / (LAST - FIRST).days * 1104


def opening(f, t, c):
    f.text(64, 118, "Krome went quiet for", "bold", 50, INK, ease(t, 0, 0.5))
    f.text(64, 262, f"{round(GAP['days'] * ease(t, 0.2, 1.0))} days", "bold", 150, TEAL, ease(t, 0.1, 0.4))
    f.text(64, 326, "Then work on it started again.", "bold", 50, INK, ease(t, c.at(1), 0.5))
    y = 500
    grow = ease(t, 0.2, 1.6)
    f.line([(88, y), (88 + 1104 * grow, y)], EDGE, 3)
    seen = {}
    for iso in D["commit_dates"]:
        level = seen[iso] = seen.get(iso, 0) + 1
        x = day_x(iso)
        if x < 88 + 1104 * grow:
            f.dot(x, y - 6 - level * 11, 4.5, BLUE)
    a = ease(t, 1.5, 0.5)
    gx0, gx1 = day_x(GAP["from"]) + 8, day_x(GAP["to"]) - 8
    f.line([(gx0, y + 14), (gx0, y + 24), (gx1, y + 24), (gx1, y + 14)], RUST, 2, a)
    f.text((gx0 + gx1) / 2, y + 54, f"No commits on main, {nice(GAP['from'])} to {nice(GAP['to'])}", "body", 24, INK, a, anchor="ms")
    f.text(64, 596, "Each dot is one commit on main, placed by author date.", "body", 21, MUTED, ease(t, 0.8, 0.5))


def parts(f, t, c):
    heading(f, "A template with four main parts", t)
    rows = [("Tauri 2", "Opens the native window and runs the Rust code", 1),
            ("Svelte 5", "Draws the interface inside that window", 1),
            ("Helios", "Light client that checks Ethereum data", 2),
            ("Tevm", "Runs and tests contracts on your machine", 2)]
    x0, y0 = 64, 126
    f.rect(x0, y0, 330, 440, WHITE, EDGE, 14, a=ease(t, 0.1))
    f.rect(x0, y0, 330, 46, WASH, EDGE, 14, a=ease(t, 0.1))
    f.text(x0 + 24, y0 + 31, "your app", "monob", 19, TEAL, ease(t, 0.1), WASH)
    for i, (name, role, cue) in enumerate(rows):
        a = ease(t, c.at(cue) + (i % 2) * 0.9, 0.5)
        y = y0 + 68 + i * 92
        f.rect(x0 + 24, y, 282, 72, WASH, r=8, a=a, on=WHITE)
        f.text(x0 + 44, y + 46, name, "bold", 30, INK, a, WASH)
        f.line([(x0 + 306, y + 36), (x0 + 306 + 70 * a, y + 36)], SLATE, 2, a)
        f.text(x0 + 396, y + 45, role, "body", 29, INK, a, limit=740)


def months():
    y, m = 2025, 2
    while (y, m) <= (2026, 12):
        yield f"{y}-{m:02}"
        y, m = (y, m + 1) if m < 12 else (y + 1, 1)


def activity(f, t, c):
    heading(f, f"{D['commits']} commits, in two bursts", t)
    f.text(64, 122, "Commits on main per month, by author date", "body", 23, MUTED, ease(t, 0.1))
    base, top, scale = 540, 170, 28
    for tick in (0, 10, 20):
        y = base - tick / scale * (base - top)
        f.line([(104, y), (1216, y)], EDGE, 1)
        f.text(92, y + 7, str(tick), "body", 20, MUTED, anchor="rs")
    keys = list(months())
    pitch = 1112 / len(keys)
    for i, key in enumerate(keys):
        n = D["commits_by_month"].get(key, 0)
        late = key >= "2026"
        h = n / scale * (base - top) * ease(t, (c.at(1) if late else 0.2) + (i % 12) * 0.12, 0.7)
        x = 104 + i * pitch + 8
        f.bar(x, base - h, pitch - 16, h, BLUE, up=True)
        if n:
            f.text(x + pitch / 2 - 8, base - h - 9, str(n), "bold", 22, INK, ease(t, (c.at(1) if late else 0.2) + 0.7), anchor="ms")
        if key in ("2025-02", "2025-06", "2025-10", "2026-02", "2026-06", "2026-10"):
            f.text(x + pitch / 2 - 8, base + 28, f"{DAY(key + '-01'):%b %Y}", "body", 20, MUTED, anchor="ms")
    f.text(660, 350, f"{GAP['days']} days without a commit", "bold", 26, INK, ease(t, c.at(1), 0.5), anchor="ms")


def hardening(f, t, c):
    heading(f, "The return was mostly hardening", t)
    f.text(64, 146, "Test and benchmark files on main", "body", 25, MUTED, ease(t, 0.2))
    before, now = D["test_files"]["before_gap"], D["test_files"]["head"]
    for row, (label, n, cue) in enumerate(((nice(GAP["from"]), before, 1), (nice(D["head_date"]), now, 1))):
        y = 196 + row * 70
        a = ease(t, 0.3 + row * 0.2)
        f.text(64, y + 10, label, "bold", 26, INK, a)
        for i in range(n):
            f.rect(250 + i * 62, y - 18, 50, 38, BLUE, r=5, a=ease(t, c.at(cue) + i * 0.09, 0.35))
        f.text(250 + n * 62 + 12, y + 11, str(n), "bold", 30, INK, ease(t, c.at(cue) + n * 0.09))
    items = [("5 Dec", "RPC addresses are checked again in Rust"),
             ("6 Dec", "Fuzz tests, a safety audit and small formal models"),
             ("17 Dec", "The form and block table fit small screens")]
    for i, (day, text) in enumerate(items):
        a = ease(t, c.at(0) + 0.6 + i * 0.35)
        f.text(64, 366 + i * 44, day, "bold", 25, TEAL, a)
        f.text(170, 366 + i * 44, text, "body", 26, INK, a)
    a = ease(t, c.at(2))
    f.rect(64, 496, 1152, 92, WASH, r=10, a=a)
    f.text(92, 553, "Our run on 25 Dec 2026", "bold", 27, INK, a, WASH)
    f.text(420, 553, "46 of 46 unit and property tests", "body", 27, INK, a, WASH)
    f.text(868, 553, "5 of 5 interface tests", "body", 27, INK, a, WASH)


def people(f, t, c):
    heading(f, "A small group of contributors", t)
    f.text(64, 126, "Commits on main per author name", "body", 23, MUTED, ease(t, 0.1))
    counts = D["commits_per_author_name"]
    for i, n in enumerate(counts):
        y = 158 + i * 54
        f.text(64, y + 25, f"Author {i + 1}", "body", 25, INK, ease(t, 0.2 + i * 0.1))
        w = 700 * n / counts[0] * ease(t, 0.3 + i * 0.1, 0.8)
        f.bar(190, y, w, 34, BLUE)
        f.text(190 + w + 14, y + 26, str(n), "bold", 26, INK, ease(t, 0.7 + i * 0.1))
    f.text(64, 452, "Two names may belong to one person.", "body", 21, MUTED, ease(t, 1.2))
    a = ease(t, c.at(1))
    f.text(64, 530, "Pull request refs on GitHub", "body", 25, INK, a)
    for i in range(D["pull_refs"]):
        p = ease(t, c.at(1) + 0.3 + i * 0.12)
        f.dot(390 + i * 46, 521, 15, BLUE, a=p)
        f.line([(383 + i * 46, 521), (388 + i * 46, 527), (398 + i * 46, 515)], WHITE, 3, p, BLUE)
    f.text(640, 530, f"{D['pull_refs_contained_in_main']} of {D['pull_refs']} are in main", "bold", 27, INK, a)


def adoption(f, t, c):
    heading(f, "How many people use it?", t)
    f.text(64, 126, "What we looked for, and what we could get", "body", 23, MUTED, ease(t, 0.1))
    rows = [("GitHub stars, forks and open issues", "Unavailable", "Not readable from our sandbox", 0),
            ("Copies of the template", "Unavailable", "degit copies are not counted publicly", 1),
            ("Apps built with Krome", "Unavailable", "The repository names none", 0),
            ("Tagged releases", str(D["tags"]), "package.json says version 0.1.0", 0),
            ("npm package from this project", "None", "The name belongs to another project", 2)]
    for i, (what, value, why, cue) in enumerate(rows):
        y = 158 + i * 80
        a = ease(t, 0.3 + i * 0.15)
        lit = ease(t, c.at(cue)) if cue else 0
        if lit:
            f.rect(48, y, 1184, 72, WASH, r=8, a=lit)
        ground = WASH if lit > 0.5 else PAPER
        f.line([(64, y + 76), (1216, y + 76)], EDGE, 1, a)
        f.text(64, y + 45, what, "body", 27, INK, a, ground)
        f.text(540, y + 45, value, "bold", 27, RUST if value == "Unavailable" else INK, a, ground)
        f.text(736, y + 45, why, "body", 25, MUTED, a, ground, limit=480)


def rivals(f, t, c):
    heading(f, "The nearest alternatives", t)
    f.text(64, 126, "Versions published on npm. This counts releases, not users.", "body", 23, MUTED, ease(t, 0.1))
    rows = [("create-tauri-app", "Native app shells", 1), ("create-eth", "Scaffold-ETH 2, Ethereum web apps", 1),
            ("create-wagmi", "Wagmi web apps", 0)]
    for i, (name, role, cue) in enumerate(rows):
        p = NPM[name]
        y = 164 + i * 94
        a = ease(t, 0.2 + i * 0.12)
        f.text(64, y + 24, name, "monob", 21, INK, a)
        f.text(64, y + 54, role, "body", 22, MUTED, a)
        w = 380 * p["versions"] / 150 * ease(t, 0.4 + i * 0.12, 0.8)
        f.bar(420, y + 6, w, 36, BLUE)
        f.text(420 + w + 14, y + 33, str(p["versions"]), "bold", 26, INK, ease(t, 0.9 + i * 0.12))
        f.text(1216, y + 24, f"First {nice(p['first_published'])}", "body", 22, MUTED, a, anchor="rs")
        f.text(1216, y + 54, f"{p['latest']} on {nice(p['latest_published'])}", "body", 22, INK, a, anchor="rs")
    a = ease(t, c.at(2))
    f.rect(64, 462, 1152, 124, WASH, r=10, a=a)
    f.text(92, 512, "krome", "monob", 24, TEAL, a, WASH)
    f.text(420, 512, "Native shell with a light client inside", "bold", 28, INK, a, WASH)
    f.text(420, 552, "Copied from Git, with no tagged versions. First commit 14 Feb 2025.", "body", 23, INK, a, WASH)


def risks(f, t, c):
    heading(f, "Known gaps before you ship", t)
    rows = [("One network", "The built-in light client accepts chain ID 1, Ethereum mainnet.", "helios-config.ts, helios.rs", 1),
            ("Open advisories", "2 critical and 3 high npm advisories as of 6 Dec 2026.", "SECURITY.md", 0),
            ("No content policy", "The window sets no Content Security Policy.", "tauri.conf.json", 0),
            ("Shared demo ID", "The WalletConnect project ID should be replaced.", "SECURITY.md", 0)]
    for i, (name, text, source, cue) in enumerate(rows):
        y = 134 + i * 112
        a = ease(t, 0.2 + i * 0.18)
        lit = ease(t, c.at(1)) if cue else 0
        f.rect(64, y, 1152, 98, WHITE, EDGE, 10, a=a)
        f.rect(64, y, 1152, 98, None, BLUE, 10, 3, a=lit, on=WHITE)
        f.text(92, y + 58, name, "bold", 29, INK, a, WHITE)
        f.text(350, y + 44, text, "body", 26, INK, a, WHITE)
        f.text(350, y + 76, source, "mono", 17, MUTED, a, WHITE)


def close(f, t, c):
    f.text(64, 122, "Recently hardened. Adoption unproven.", "bold", 50, INK, ease(t, 0, 0.5))
    lines = [("Good for", "learning the stack, or starting a small native app on mainnet"),
             ("Check first", "advisories, content policy, project ID, and your own RPC")]
    for i, (k, v) in enumerate(lines):
        a = ease(t, 0.5 + i * 0.4)
        f.text(64, 206 + i * 52, k, "bold", 28, TEAL, a)
        f.text(230, 206 + i * 52, v, "body", 28, INK, a)
    sources(f, 64, 356, [
        f"github.com/evmts/krome, main at {D['head'][:12]}, {nice(D['head_date'])}: git history, refs and files",
        f"registry.npmjs.org: create-tauri-app, create-eth, create-wagmi and krome, read {nice(D['observed'])}",
        "SECURITY.md, tauri.conf.json, package.json and README.md at the same commit",
        "Test results: our own run of the project's suites, 25 Dec 2026",
    ], ease(t, 0.8), 22)
    f.text(64, 562, "Unavailable: stars, forks, issues, download counts and hosted CI status.", "body", 22, INK, ease(t, 1.1))


VIDEO = Video("state", "Krome: state of the project, December 2026", [
    Scene(opening, "Krome is a starter template for native blockchain apps.",
          "Its main branch went quiet for 602 days, then work resumed.",
          "This is where it stands on 25 December 2026."),
    Scene(parts, "You copy it, rename it, and build your own app on top.",
          "Tauri supplies the window. Svelte draws the interface.",
          "Helios checks chain data. Tevm runs contracts on your machine."),
    Scene(activity, "31 of its 43 commits landed between February and April 2025.",
          "Work resumed on 24 November 2026, with 12 commits since."),
    Scene(hardening, "The return was mostly hardening: tests, input checks and fixes.",
          "Test and benchmark files grew from 1 to 11.",
          "We ran the unit and interface tests. All of them passed."),
    Scene(people, "Five author names appear on main. One made 29 of the 43 commits.",
          "Five pull request refs exist, and all five are in main."),
    Scene(adoption, "How many people use it? We found no public figure.",
          "The template is copied with degit, which leaves no public count.",
          "On npm, the name krome is an unrelated Chrome extension tool."),
    Scene(rivals, "Nearby starters are older and publish versioned releases.",
          "One covers native shells, the others Ethereum web apps.",
          "Our reading: Krome stands out by putting a light client in the app."),
    Scene(risks, "The project's own notes list work to do before you ship.",
          "The built-in light client also supports only Ethereum mainnet."),
    Scene(close, "So: recently hardened, still small, and adoption is unproven.",
          "Treat it as a starting point, and close those gaps first.", tail=1.5),
])
