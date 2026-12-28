"""Product: a tutorial that replays a captured run of the real Krome page."""
from kit import *

RUN = data("run")
CHECKS = data("project_checks")
OK, BAD, OUT = RUN["success"], RUN["rejected"], RUN["outage"]
START = "Start Helios and Get Latest Block"
AX, AY, AW, AH = 560, 40, 656, 566


def short(text, keep=20):
    return text if len(text) <= 2 * keep + 1 else f"{text[:keep]}…{text[-8:]}"


def ui_at(run, ms):
    """The page state the capture recorded at a moment, or the untouched form."""
    state = {"status": "", "button": START, "disabled": False, "rows": []}
    for entry in run["ui"]:
        if entry["t"] <= ms:
            state = entry
    return state


def cell(f, x, y, w, label, value, a, lit=0.0, mark=BLUE):
    f.text(x, y, label, "bold", 18, INK, a, WHITE)
    f.rect(x, y + 9, w, 38, WHITE, SLATE, 6, a=a, on=WHITE)
    if lit > 0:
        f.rect(x - 3, y + 6, w + 6, 44, None, mark, 8, 3, a=lit, on=WHITE)
    f.text(x + 12, y + 34, value, "body", 18, INK, a, WHITE, limit=w - 20)


def app(f, state, chain="1", a=1.0, lit=(), press=0.0, flash=None, mark_rows=(), mark=BLUE):
    """The page, redrawn from recorded text. `lit` marks inputs, 0 to 2, or 3 for status."""
    lit = dict(lit)
    f.rect(AX, AY, AW, AH, PAPER, SLATE, 12, a=a)
    f.rect(AX, AY, AW, 34, WASH, SLATE, 12, a=a)
    f.text(AX + AW / 2, AY + 24, "Krome", "bold", 18, INK, a, WASH, "ms")
    f.text(AX + 24, AY + 72, "Helios with Svelte Runes", "bold", 27, INK, a)
    f.rect(AX + 24, AY + 88, AW - 48, 132, WHITE, EDGE, 10, a=a)
    fx, fy = AX + 40, AY + 114
    cell(f, fx, fy, 212, "RPC URL:", OK["fields"]["RPC URL:"], a, lit.get(0, 0), mark)
    cell(f, fx + 224, fy, 268, "Consensus RPC:", OK["fields"]["Consensus RPC:"], a, lit.get(1, 0), mark)
    cell(f, fx + 504, fy, 72, "Chain ID:", chain, a, lit.get(2, 0), mark)
    grow = 2 * press
    button = MUTED if state["disabled"] else TEAL
    f.rect(fx + grow, fy + 58 + grow, 300 - 2 * grow, 36 - 2 * grow, button, r=6, a=a, on=WHITE)
    f.text(fx + 150, fy + 82, state["button"], "bold", 18, WHITE, a, button, "ms", 290)
    if state["status"]:
        for i, line in enumerate(wrap(state["status"], AW - 60, "body", 21)):
            f.text(AX + 30, AY + 247 + i * 24, line, "body", 21, INK, a, limit=AW - 60)
        if lit.get(3):
            lines = len(wrap(state["status"], AW - 60, "body", 21))
            f.rect(AX + 20, AY + 225, AW - 40, 8 + 25 * lines, None, mark, 6, 3, a=lit[3])
    x, y, w = AX + 24, AY + 284, AW - 48
    f.rect(x, y, w, 30, WASH, EDGE, a=a)
    f.text(x + 12, y + 21, "Field", "bold", 18, INK, a, WASH)
    f.text(x + 152, y + 21, "Value", "bold", 18, INK, a, WASH)
    y += 30
    for name, value in state["rows"]:
        fill = WHITE
        if flash and name in ("number", "hash", "parentHash", "timestamp"):
            fill = "#%02x%02x%02x" % mix(WHITE, "#cfe9f0", flash)
        if name == "withdrawals":
            value = "index 0x1, amount 0x10"
        f.rect(x, y, w, 35, fill, EDGE, a=a)
        if name in mark_rows:
            f.rect(x + 1, y + 1, w - 2, 33, None, BLUE, 4, 3, on=fill)
        f.text(x + 12, y + 24, name, "bold", 18, INK, a, fill)
        f.text(x + 152, y + 24, short(value.replace("\n", "  ")), "mono", 17, INK, a, fill, limit=w - 160)
        y += 35


def step(f, t, number, title):
    a = ease(t, 0, 0.4)
    f.text(64, 88, str(number), "bold", 60, TEAL, a)
    f.para(64, 142, title, 440, 37, "bold", 1.12, a=a)


def note(f, y, text, a=1.0, color=INK, size=25, limit=440):
    f.para(64, y, text, limit, size, color=color, a=a)


def calls_box(f, y, count, a):
    f.rect(64, y, 440, 104, WASH, r=10, a=a)
    f.text(88, y + 72, str(count), "bold", 60, INK, a, WASH)
    f.text(164, y + 62, "calls sent to Rust", "body", 27, INK, a, WASH)


def opening(f, t, c):
    a = ease(t, 0, 0.5)
    f.para(64, 128, "Follow the chain head in your own app window", 440, 47, "bold", 1.1, a=a)
    note(f, 356, "You will copy Krome, start its light client, and check that new blocks arrive.", ease(t, 0.4))
    b = ease(t, c.at(1))
    f.rect(64, 474, 440, 118, WASH, r=10, a=b)
    f.para(86, 508, "Shown here: the real page, redrawn from a recorded run. A stand-in answered for Rust, so block values are made up.",
           400, 21, a=b, on=WASH)
    ms = max(0, (t - 0.6) * 1700)
    app(f, ui_at(OK, 1600 + ms), a=ease(t, 0.2))


def install(f, t, c):
    step(f, t, 1, "Copy the template")
    shown = [("$", "npx degit evmts/krome my-app", 0.3), ("$", "cd my-app", 0.8), ("$", "corepack enable", 1.2),
             ("$", "pnpm install", 1.6), ("", "Packages: +637", 2.2), ("", "Done in 9.1s using pnpm v12.30.1", 2.5)]
    terminal(f, 560, 56, 656, [(k, s, ease(t, at, 0.3)) for k, s, at in shown], ease(t, 0.1), 21)
    note(f, 262, "You need Node 22.13 or later. The native window also needs Rust and Tauri's system libraries.", ease(t, 0.5))
    b = ease(t, c.at(1))
    terminal(f, 560, 336, 656, [("$", "pnpm tauri dev", 1)], b, 21)
    f.text(560, 444, "Opens the native window with hot reload.", "body", 25, INK, b)
    f.text(560, 482, "Not run for this video. We ran the web build of the page.", "body", 23, MUTED, b)


def form(f, t, c):
    step(f, t, 2, "Look at the three inputs")
    items = [("RPC URL", "Where block data comes from"), ("Consensus RPC", "What Helios checks that data against"),
             ("Chain ID", "1 is Ethereum mainnet")]
    lit = {}
    for i, (name, text) in enumerate(items):
        start = c.at(1) + i * 1.0
        a = ease(t, start, 0.35)
        f.text(64, 262 + i * 92, name, "bold", 28, TEAL, a)
        f.text(64, 294 + i * 92, text, "body", 24, INK, a, limit=450)
        lit[i] = a * (1 - ease(t, start + 1.0, 0.3)) if i < 2 else a
    app(f, ui_at(OK, 0), lit=lit)


def reject(f, t, c):
    step(f, t, 3, "Make it fail on purpose")
    chain = "1" if t < 0.9 else "10"
    clicked = c.at(1) - 0.2
    on = t >= clicked
    press = max(0, 1 - abs(t - clicked) / 0.2)
    app(f, ui_at(BAD, 999 if on else 0), chain, lit={2: ease(t, 0.5) * (1 - ease(t, clicked, 0.3)), 3: ease(t, clicked + 0.2)}, press=press, mark=RUST)
    note(f, 262, "Set Chain ID to 10, then press Start.", ease(t, 0.4))
    a = ease(t, clicked + 0.5)
    calls_box(f, 350, len(BAD["calls"]), a)
    note(f, 500, "The page caught it before anything left the window.", a)


def start(f, t, c):
    step(f, t, 4, "Start it properly")
    clicked = 1.6
    done = c.at(2)
    chain = "10" if t < 0.7 else "1"
    ms = 0 if t < clicked else 800 if t < done else 1600
    state = ui_at(OK, ms) if t >= 0.7 else ui_at(BAD, 999)
    app(f, state, chain, lit={2: ease(t, 0.3) * (1 - ease(t, clicked, 0.3)), 3: ease(t, done + 0.1)},
        press=max(0, 1 - abs(t - clicked) / 0.2))
    note(f, 262, "Set Chain ID back to 1, then press Start.", ease(t, 0.3))
    note(f, 346, "The button changes to Starting Helios... and waits for the sync.", ease(t, c.at(1)))
    note(f, 462, "How long a real sync takes was not measured here.", ease(t, c.at(1) + 0.6), MUTED, 22)


def blocks(f, t, c):
    step(f, t, 5, "Watch the head move")
    ms = 1522 + t * 1000
    polls = [x for x in OK["calls"] if x["cmd"] == "get_latest_block"]
    entry = max((u for u in OK["ui"] if u["t"] <= ms + 80), key=lambda u: u["t"])
    age = (ms + 80 - entry["t"]) / 1000
    app(f, entry, flash=max(0, 1 - age / 1.2))
    note(f, 236, "One dot per request, replayed at real speed. A tall bar means the table changed.", 1, MUTED, 22)
    base, last = 420, None
    f.line([(64, base), (504, base)], EDGE, 2)
    for i, call in enumerate(polls):
        x = 78 + i * 35
        if call["t"] <= ms:
            fresh = call["result"] != last
            p = ease(ms / 1000, call["t"] / 1000, 0.3)
            if fresh:
                f.bar(x - 8, base - 88 * p, 16, 88 * p, BLUE, up=True)
            f.dot(x, base + 18, 6, BLUE if fresh else None, SLATE if not fresh else None, a=p)
        last = call["result"]
    made = [p for p in polls if p["t"] <= ms]
    f.text(64, 500, str(len(made)), "bold", 46, INK)
    f.text(124, 498, "requests", "body", 26, INK)
    f.text(284, 500, str(len({p["result"] for p in made})), "bold", 46, INK)
    f.text(320, 498, "table updates", "body", 26, INK)
    note(f, 548, "The stand-in moves the head every fourth request.", 1, MUTED, 21)


def confirm(f, t, c):
    step(f, t, 6, "Check that it worked")
    checks = [("Status", "Helios started successfully."), ("Number", "It climbs as blocks arrive"),
              ("Parent hash", "It equals the hash you saw one block earlier")]
    times = [0.4, c.at(1), c.at(2)]
    f.rect(560, 40, 656, 566, WHITE, EDGE, 12)
    seen = [u for u in OK["ui"] if u["rows"]][:3]
    for i, u in enumerate(seen):
        row = dict(u["rows"])
        y = 104 + i * 166
        a = ease(t, 0.3 + i * 0.25)
        f.rect(584, y - 42, 608, 134, PAPER, EDGE, 10, a=a, on=WHITE)
        for j, key in enumerate(("number", "hash", "parentHash")):
            f.text(604, y - 8 + j * 37, key, "bold", 21, INK, a)
            f.text(740, y - 8 + j * 37, short(row[key], 18), "mono", 19, INK, a)
        n = ease(t, times[1])
        f.rect(732, y - 32, 90, 33, None, BLUE, 6, 3, a=n)
        if i:
            p = ease(t, times[2] + (i - 1) * 0.5)
            turn = 1110 + i * 28
            f.arrow([(1056, y - 143), (turn, y - 143), (turn, y + 60), (1056, y + 60)], BLUE, 3, p)
    for i, ((k, v), at) in enumerate(zip(checks, times)):
        a = ease(t, at)
        y = 262 + i * 104
        f.dot(80, y - 9, 16, TEAL, a=a)
        f.line([(73, y - 9), (78, y - 3), (88, y - 15)], WHITE, 3, a, TEAL)
        f.text(110, y, k, "bold", 28, INK, a)
        f.para(110, y + 31, v, 390, 23, color=MUTED, a=a)


def outage(f, t, c):
    step(f, t, 7, "Know the failure message")
    polls = [x for x in OUT["calls"] if x["cmd"] == "get_latest_block"]
    lasting = c.at(1) - 0.3
    n = min(len(polls), int(max(0, t - 0.5) / (lasting - 0.5) * len(polls)) + (t > 0.5))
    app(f, ui_at(OUT, 11000 if t >= lasting else 500), lit={3: ease(t, lasting + 0.1)}, mark=RUST)
    f.text(64, 262, "Failed requests in a row", "body", 25, INK, ease(t, 0.2))
    for i in range(len(polls)):
        x, y = 64 + (i % 6) * 62, 286 + (i // 6) * 62
        f.rect(x, y, 50, 50, None, EDGE, 8, 2)
        if i < n:
            f.rect(x, y, 50, 50, RUST_WASH, RUST, 8, 2)
            f.text(x + 25, y + 34, str(i + 1), "bold", 25, INK, on=RUST_WASH, anchor="ms")
    a = ease(t, lasting + 0.2)
    note(f, 466, "The 11th failure ends the polling. Fix the RPC, then press Start again.", a)
    note(f, 566, "Shown faster than real time: about 10 s.", ease(t, 0.4), MUTED, 21)


def verify(f, t, c):
    step(f, t, 8, "Run the project's own checks")
    p = [ease(t, x, 0.3) for x in (0.3, 0.9, c.at(1), c.at(1) + 0.5, c.at(1) + 0.9)]
    terminal(f, 560, 56, 656, [("$", "pnpm test", p[0]), ("", "Test Files  6 passed (6)", p[1]), ("", "     Tests  46 passed (46)", p[1])], 1, 22)
    terminal(f, 560, 256, 656, [("$", "pnpm build && pnpm test:e2e", p[2]), ("", "5 passed (5.6s)", p[3])], p[2], 22)
    note(f, 262, "The first suite covers input checks, polling, formatting and a sample contract.", p[0])
    note(f, 400, "The second drives the built page in a browser.", p[2])
    f.text(560, 446, "Not run here", "bold", 25, INK, p[4])
    f.text(560, 482, "Rust tests, the native window, and a live Helios sync.", "body", 24, INK, p[4])
    f.text(560, 514, "Our sandbox lacked the libraries and network access.", "body", 24, MUTED, p[4])


def close(f, t, c):
    f.text(64, 118, "Now make it yours", "bold", 50, INK, ease(t, 0, 0.5))
    rows = [("package.json", "name and description"), ("tauri.conf.json", "product name, identifier and window title"),
            ("+page.svelte", "your RPC address and WalletConnect project ID")]
    for i, (k, v) in enumerate(rows):
        a = ease(t, 0.4 + i * 0.35)
        f.text(64, 192 + i * 52, k, "monob", 23, TEAL, a)
        f.text(340, 192 + i * 52, v, "body", 28, INK, a)
    sources(f, 64, 382, [
        "github.com/evmts/krome at 50e6a1b4fa16: docs/getting-started.md, README.md",
        "Page and behavior: src/routes/+page.svelte, src/lib/block-poller.ts",
        "Recorded run and test results: this bundle, data/run.json and data/project_checks.json",
    ], ease(t, 0.8), 22)
    f.text(64, 540, "Page redrawn from recorded text. Wallet button left out, long hashes shortened.", "body", 22, INK, ease(t, 1.1))


VIDEO = Video("product", "Krome: follow the chain head in your own app window", [
    Scene(opening, "In this tutorial you run Krome and watch new blocks arrive.",
          "The page is real. The blocks are synthetic, from a stand-in for Rust."),
    Scene(install, "Copy the template and install it. The install took us 9 seconds.",
          "Then pnpm tauri dev opens the native window."),
    Scene(form, "The form has three inputs, already filled in.",
          "They are the data source, the source to check it against, and the chain."),
    Scene(reject, "First, make it fail. Type chain ID 10 and press Start.",
          "The page names the problem and sends nothing to Rust."),
    Scene(start, "Change it back to 1 and press Start.",
          "The button waits while Helios syncs.",
          "Then the status line confirms it started."),
    Scene(blocks, "Krome now asks for the latest block once a second.",
          "The table changes only when the block hash is new."),
    Scene(confirm, "How do you know it worked? First, the status says so.",
          "Second, the block number climbs.",
          "Third, each parent hash matches the block before it."),
    Scene(outage, "If the RPC fails, polling stops after 11 failures in a row.",
          "The status says what happened and what to check."),
    Scene(verify, "Before you build on it, run the tests. All 46 passed for us.",
          "The five browser tests passed too."),
    Scene(close, "Next, rename the app and add your own RPC and project ID.", tail=2.5),
])
