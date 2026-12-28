"""Engineering: one press of Start, traced through the source."""
from kit import *

RUN, CODE, BENCH = data("run"), data("excerpts"), data("bench")
STATIONS = ("+page.svelte", "validateHeliosParams", "RustBridge", "start_helios", "pollLatestBlock", "get_latest_block", "BlockTable")
OK, OUT = RUN["success"], RUN["outage"]


def spots():
    size = 16
    widths = [width(s, "mono", size) for s in STATIONS]
    gap = (1152 - sum(widths)) / (len(widths) - 1)
    x, result = 64, []
    for w in widths:
        result.append((x, w))
        x += w + gap
    return result


SPOTS = spots()


def rail(f, t, index, before=None):
    """The seven stations, with the marker gliding from the previous one."""
    before = index if before is None else before
    p = ease(t, 0.1, 0.8)
    x = SPOTS[before][0] + (SPOTS[index][0] - SPOTS[before][0]) * p
    w = SPOTS[before][1] + (SPOTS[index][1] - SPOTS[before][1]) * p
    f.line([(64, 56), (1216, 56)], EDGE, 3)
    f.rect(x, 53, w, 6, BLUE, r=3)
    for i, (name, (sx, sw)) in enumerate(zip(STATIONS, SPOTS)):
        f.text(sx, 42, name, "monob" if i == index else "mono", 16, INK if i == index else MUTED)


def head(f, t, text):
    f.text(64, 116, text, "bold", 38, INK, ease(t, 0, 0.4), limit=1152)


def opening(f, t, c):
    f.text(64, 136, "An RPC server can lie.", "bold", 62, INK, ease(t, 0, 0.5))
    f.text(64, 206, "How does Krome show a block you can trust?", "bold", 46, TEAL, ease(t, 0.5, 0.5))
    a0 = c.at(1)
    y = 330
    for i, name in enumerate(STATIONS):
        col, row = i % 4, i // 4
        x, yy = 64 + col * 294, y + row * 130
        a = ease(t, a0 + i * 0.22, 0.4)
        f.rect(x, yy, 262, 74, WHITE, SLATE, 10, a=a)
        f.text(x + 131, yy + 44, name, "monob", 18, INK, a, WHITE, "ms", 250)
        if col < 3 and i < 6:
            f.arrow([(x + 264, yy + 37), (x + 292, yy + 37)], SLATE, 2, a)
    f.arrow([(64 + 3 * 294 + 131, y + 76), (64 + 3 * 294 + 131, y + 102), (195, y + 102), (195, y + 128)], SLATE, 2, ease(t, a0 + 0.9))


def overview(f, t, c):
    f.text(64, 84, "Two processes, two commands", "bold", 42, INK, ease(t, 0, 0.4))
    a = ease(t, 0.1)
    f.rect(64, 118, 480, 330, WHITE, SLATE, 12, a=a)
    f.text(88, 156, "WebView", "bold", 28, INK, a, WHITE)
    f.text(520, 156, "Svelte 5", "body", 22, MUTED, a, WHITE, "rs")
    for i, name in enumerate(("+page.svelte", "validateHeliosParams", "RustBridge", "pollLatestBlock", "BlockTable")):
        f.rect(88, 176 + i * 52, 432, 42, WASH, r=6, a=a, on=WHITE)
        f.text(108, 203 + i * 52, name, "mono", 19, INK, a, WASH)
    b = ease(t, 1.2)
    f.rect(780, 118, 436, 330, WHITE, SLATE, 12, a=b)
    f.text(804, 156, "Rust process", "bold", 28, INK, b, WHITE)
    f.text(1192, 156, "Tauri 2", "body", 22, MUTED, b, WHITE, "rs")
    d = ease(t, c.at(1))
    for i, name in enumerate(("start_helios", "get_latest_block")):
        y = 197 + i * 104
        f.arrow([(544, y), (780, y)], BLUE, 3, ease(t, c.at(1) + i * 0.4))
        f.text(662, y - 12, name, "monob", 18, INK, ease(t, c.at(1) + i * 0.4), anchor="ms", limit=220)
        f.rect(804, y - 21, 388, 42, WASH, r=6, a=d, on=WHITE)
        f.text(824, y + 6, name, "mono", 19, INK, d, WASH)
    e = ease(t, c.at(2))
    f.rect(804, 366, 388, 58, INK, r=8, a=e, on=WHITE)
    f.text(998, 403, "Helios light client", "bold", 25, WHITE, e, INK, "ms")
    for x, name, role in ((640, "Execution RPC", "Block data, not trusted"), (944, "Consensus RPC", "Light client data, trusted")):
        f.rect(x, 510, 272, 84, WHITE, RUST if x == 640 else TEAL, 10, 2, a=e)
        f.text(x + 136, 545, name, "bold", 24, INK, e, WHITE, "ms")
        f.text(x + 136, 575, role, "body", 21, MUTED, e, WHITE, "ms", 256)
        cx = x + 200 if x == 640 else x + 136
        f.arrow([(cx, 510), (cx, 426)] if x != 640 else [(cx, 510), (cx, 478), (868, 478), (868, 426)], SLATE, 2, e)
    f.para(64, 500, "Helios checks the block data against the consensus light client.", 520, 26, a=e)
    f.para(64, 578, "Source: docs/architecture.md, SECURITY.md", 520, 20, color=MUTED, a=e)


def gate(f, t, c):
    rail(f, t, 1, 0)
    head(f, t, "Gate one, in the page")
    code(f, 64, 142, CODE["validate"], 20, ease(t, 0.2), w=1152)
    f.text(64, 344, "Four inputs, run through the real function", "body", 24, MUTED, ease(t, c.at(1)))
    for i, case in enumerate(RUN["validation"]):
        a = ease(t, c.at(1) + 0.2 + i * 0.3, 0.35)
        y = 362 + i * 62
        ok = case["output"]["ok"]
        f.rect(64, y, 1152, 54, WHITE, EDGE, 8, a=a)
        f.text(88, y + 34, case["input"]["rpcUrl"], "mono", 19, INK, a, WHITE)
        f.text(440, y + 34, f"chain {case['input']['chainId']}", "mono", 19, INK, a, WHITE)
        f.dot(590, y + 27, 9, BLUE if ok else None, None if ok else RUST, 3, a, WHITE)
        f.text(614, y + 34, "Accepted" if ok else "Rejected", "bold", 23, INK, a, WHITE)
        f.text(740, y + 34, "" if ok else case["output"]["errors"][0], "body", 22, MUTED, a, WHITE, limit=460)


def bridge(f, t, c):
    rail(f, t, 2, 1)
    head(f, t, "One message crosses to Rust")
    code(f, 64, 142, CODE["bridge"], 20, ease(t, 0.2), w=1152)
    call = OK["calls"][0]
    a = ease(t, c.at(1))
    slide = 40 * (1 - a)
    f.text(64, 344, "The message captured from the running page", "body", 24, MUTED, a)
    f.rect(64 + slide, 362, 760, 218, INK, r=10, a=a)
    f.text(92 + slide, 406, call["cmd"], "monob", 23, "#7fc4d1", a, INK)
    for i, (k, v) in enumerate(call["args"].items()):
        f.text(92 + slide, 450 + i * 42, f"{k}:", "mono", 21, "#b9d3dd", a, INK)
        f.text(286 + slide, 450 + i * 42, json.dumps(v), "mono", 21, WHITE, a, INK, limit=520)
    f.arrow([(840, 471), (920, 471)], BLUE, 3, ease(t, c.at(1) + 0.4))
    f.rect(932, 416, 284, 110, WHITE, SLATE, 10, a=a)
    f.text(1074, 480, "Rust process", "bold", 27, INK, a, WHITE, "ms")


def rust_gate(f, t, c):
    rail(f, t, 3, 2)
    head(f, t, "Gate two, in Rust")
    focus = {0} if t < 1.6 else {1, 2}
    code(f, 64, 142, CODE["gates"], 18.5, ease(t, 0.2), w=1152, focus=focus)
    y = 366
    labels = [("Page", "First check", TEAL), ("Rust", "Checks them again", TEAL), ("Network", "Requests go out", SLATE)]
    a = ease(t, 0.5)
    for i, (name, role, color) in enumerate(labels):
        x = 64 + i * 410
        f.rect(x, y, 332, 100, WHITE, color, 10, 2, a=a)
        f.text(x + 166, y + 44, name, "bold", 28, INK, a, WHITE, "ms")
        f.text(x + 166, y + 76, role, "body", 23, MUTED, a, WHITE, "ms")
        if i < 2:
            f.arrow([(x + 334, y + 50), (x + 408, y + 50)], SLATE, 3, a)
    p = ease(t, c.at(1), 0.9)
    if p > 0:
        path = 566 * p
        f.line([(230, y + 104), (230, y + 146), (230 + path * 0.72, y + 146)], RUST, 3, p)
        if p > 0.9:
            f.arrow([(230, y + 146), (640, y + 146), (640, y + 104)], RUST, 3, 1)
        f.text(250, y + 182, "A call that skips the page's check still meets this one.", "body", 25, INK, p)


def swap(f, t, c):
    rail(f, t, 3)
    head(f, t, "Sync first, then swap")
    focus = {0, 1, 2, 3, 4} if t < c.at(1) else {6, 7, 8}
    code(f, 64, 142, CODE["swap"], 18, ease(t, 0.2), w=770, focus=focus)
    x, w = 866, 350
    f.text(x, 172, "HeliosState", "monob", 21, TEAL)
    f.rect(x, 188, w, 96, None, SLATE, 10, 2)
    p = ease(t, c.at(1) + 0.3, 0.9)
    old = 1 - ease(t, c.at(1) + 1.2, 0.8)
    oy, ny = 202 + 262 * p, 334 - 132 * p
    f.rect(x + 14, oy, w - 28, 68, WASH, SLATE, 8, a=0.35 + 0.65 * old)
    f.text(x + w / 2, oy + 42, "Old client" if p < 0.6 else "Old client, shut down", "body", 24, INK, 0.5 + 0.5 * old, WASH, "ms")
    ready = t > c.at(1)
    f.rect(x + 14, ny, w - 28, 68, TEAL if ready else WHITE, TEAL, 8, 2)
    f.text(x + w / 2, ny + 42, "New client, synced" if ready else "New client, syncing", "bold", 24,
           WHITE if ready else INK, on=TEAL if ready else WHITE, anchor="ms")
    if not ready:
        f.rect(x + 14, 412, (w - 28) * min(1, t / c.at(1)), 6, BLUE, r=3)
        f.rect(x + 14, 412, w - 28, 6, None, EDGE, 3, 1)
    f.text(x, 574, "First start: there is no old client.", "body", 21, MUTED, ease(t, c.at(1) + 1))


def poll(f, t, c):
    rail(f, t, 4, 3)
    head(f, t, "Ask every second, redraw on change")
    code(f, 64, 142, CODE["poll"], 19, ease(t, 0.2), w=560, focus=None if t < c.at(2) else {2, 3, 4})
    polls = [x for x in OK["calls"] if x["cmd"] == "get_latest_block"]
    span = max(0.0, (t - 0.8) * 2600)
    origin = polls[0]["t"]
    f.text(664, 170, "Our recorded run", "bold", 25, INK)
    x0, y0 = 680, 450
    f.text(664, 204, "Head block number, by seconds since the first request", "body", 21, MUTED)
    heads = list(dict.fromkeys(p["result"] for p in polls))
    names = [dict(u["rows"])["number"] for u in OK["ui"] if u["rows"]]
    for i, name in enumerate(names):
        y = y0 - 20 - i * 58
        f.line([(742, y), (1216, y)], EDGE, 1)
        f.text(730, y + 6, name, "mono", 17, MUTED, anchor="rs")
    last = None
    for p in polls:
        s = p["t"] - origin
        fresh = p["result"] != last
        last = p["result"]
        if s > span:
            continue
        x, y = 760 + s / 12000 * 440, y0 - 20 - heads.index(p["result"]) * 58
        f.dot(x, y, 9 if fresh else 7, BLUE if fresh else PAPER, None if fresh else SLATE, 2)
    for s in (0, 4, 8, 12):
        f.text(760 + s / 12 * 440, y0 + 22, f"{s} s", "body", 20, MUTED, anchor="ms")
    a = ease(t, 0.8)
    f.dot(680, 519, 9, BLUE, a=a)
    f.text(700, 526, "New hash, table redrawn", "body", 23, INK, a)
    f.dot(960, 519, 7, PAPER, SLATE, a=a)
    f.text(978, 526, "Same hash, dropped", "body", 23, INK, a)
    b = ease(t, c.at(1))
    f.text(64, 466, f"{len(polls)}", "bold", 64, INK, b)
    f.text(144, 460, "requests", "body", 28, INK, b)
    f.text(300, 466, f"{len(heads)}", "bold", 64, TEAL, b)
    f.text(346, 460, "table updates", "body", 28, INK, b)
    f.text(64, 588, "The stand-in moved the head every fourth request. Ethereum's own pace is one slot per 12 s.", "body", 21, MUTED, b)


def latest(f, t, c):
    rail(f, t, 5, 4)
    head(f, t, "Hold the lock briefly, then wait")
    code(f, 64, 142, CODE["latest"], 18.5, ease(t, 0.2), w=1152, focus={1} if t < c.at(1) else {2, 3, 4, 5, 6})
    y = 470
    f.text(64, y + 6, "State lock", "body", 23, INK)
    f.text(64, y + 66, "Fetch block", "body", 23, INK)
    f.line([(220, y - 22), (220, y + 84)], EDGE, 2)
    grow = 900 * ease(t, 1.2, max(1.5, c.at(1) - 0.6))
    f.bar(222, y - 18, 34 * ease(t, 0.5, 0.4), 32, RUST)
    f.text(270, y + 6, "Held only while the pointer is copied", "body", 23, INK, ease(t, 0.8))
    f.bar(258, y + 42, grow, 32, BLUE)
    if grow > 500:
        f.text(280, y + 66, "Helios gets and checks the block with no lock held", "bold", 23, WHITE, ease(t, c.at(1) - 0.8), BLUE)
    f.text(64, 596, "Diagram of the order of steps. Durations are not measured.", "body", 21, MUTED)


def budget(f, t, c):
    rail(f, t, 4, 5)
    head(f, t, "What if the RPC goes down?")
    code(f, 64, 142, CODE["budget"], 16.5, ease(t, 0.2), w=1152, focus=None if t < c.at(1) else {1, 2, 3})
    polls = [x for x in OUT["calls"] if x["cmd"] == "get_latest_block"]
    base, unit = 572, 11.5
    n = min(len(polls), int(max(0, (t - 0.6) / (c.at(1) - 0.8)) * len(polls)))
    limit = base - 10 * unit
    f.line([(130, base), (820, base)], SLATE, 1.5)
    for i in range(n):
        over = i + 1 > 10
        f.bar(140 + i * 61, base - (i + 1) * unit, 44, (i + 1) * unit, RUST if over else BLUE, up=True)
        f.text(162 + i * 61, base + 24, f"{(polls[i]['t'] - polls[0]['t']) / 1000:.0f} s", "body", 19, MUTED, anchor="ms")
    for x in range(130, 820, 16):
        f.line([(x, limit), (x + 9, limit)], RUST, 2)
    f.text(130, limit - 12, "Limit: 10 failures in a row", "body", 22, INK)
    f.text(118, base + 4, "0", "body", 19, MUTED, anchor="rs")
    f.text(118, limit + 6, "10", "body", 19, MUTED, anchor="rs")
    a = ease(t, c.at(1))
    f.rect(860, 440, 356, 146, RUST_WASH, RUST, 10, 2, a=a)
    f.para(882, 474, OUT["ui"][-1]["status"], 316, 23, a=a, on=RUST_WASH)


def table(f, t, c):
    rail(f, t, 6, 4)
    head(f, t, "The value's shape picks the layout")
    code(f, 64, 142, CODE["classify"], 17, ease(t, 0.2), w=836)
    kinds = [("text", "a line of text"), ("list of text", "a list"), ("list of objects", "a nested table"), ("object", "indented JSON")]
    for i, (k, v) in enumerate(kinds):
        a = ease(t, 0.5 + i * 0.25)
        y = 194 + i * 44
        f.text(930, y, k, "bold", 23, INK, a)
        f.text(1084, y, v, "body", 22, MUTED, a)
    a = ease(t, c.at(1))
    f.text(64, 418, "Time to collect column names from 128 rows, in microseconds", "body", 24, INK, a)
    rows = BENCH["results"]
    for j, (key, label) in enumerate((("median", "Median"), ("p95", "95th percentile"))):
        y = 440 + j * 72
        f.text(64, y + 37, label, "body", 23, INK, a)
        for i, row in enumerate(rows):
            w = row[key] / 30 * 760 * ease(t, c.at(1) + 0.2, 0.8)
            f.bar(230, y + i * 29, w, 26, BLUE if i == 0 else SLATE)
            f.text(242 + w, y + 21 + i * 29, f"{row[key]:.1f}", "bold", 22, INK, a)
    for i, (label, color) in enumerate((("Krome", BLUE), ("Simple version", SLATE))):
        f.rect(1040, 446 + i * 32, 18, 18, color, r=4, a=a)
        f.text(1068, 462 + i * 32, label, "body", 23, INK, a)
    f.text(64, 606, "Our run of bench/columns.mjs: 1,000 samples each, Node 22.24, shared 4-core sandbox.", "body", 21, MUTED, a)


def close(f, t, c):
    f.text(64, 112, "Check twice, verify in Rust, redraw on change", "bold", 48, INK, ease(t, 0, 0.5))
    rows = [("Ran", "46 unit and property tests, 5 browser tests, the page capture and the benchmark"),
            ("Not run", "The Rust code. We read it, but could not build it or sync Helios here."),
            ("Still trusted", "The consensus RPC and the first checkpoint, says SECURITY.md")]
    for i, (k, v) in enumerate(rows):
        a = ease(t, 0.4 + i * 0.35)
        f.text(64, 184 + i * 50, k, "bold", 27, TEAL, a)
        f.text(240, 184 + i * 50, v, "body", 27, INK, a)
    sources(f, 64, 372, [
        "github.com/evmts/krome at 50e6a1b4fa16, 18 Dec 2026",
        "src/routes/+page.svelte, src/components/BlockTable.svelte, docs/architecture.md, SECURITY.md",
        "src/lib: helios-config.ts, rust-bridge.ts, block-poller.ts, block-format.ts",
        "src-tauri/src/helios.rs, bench/columns.mjs",
        "Recorded run: this bundle, data/run.json, with synthetic blocks",
    ], ease(t, 0.8), 22)


VIDEO = Video("engineering", "Krome: one press of Start, traced through the source", [
    Scene(opening, "An RPC server can lie. How does Krome show a block you can trust?",
          "Follow one press of Start through seven named pieces."),
    Scene(overview, "The page runs in a WebView. Chain access runs in Rust.",
          "Only two commands cross between them.",
          "In Rust, Helios checks block data against the consensus network."),
    Scene(gate, "Gate one needs a web address and a supported chain.",
          "We tried four inputs on it. One was accepted."),
    Scene(bridge, "RustBridge turns the form into one message.",
          "This is the message the real page sent."),
    Scene(rust_gate, "Rust checks the same things again.",
          "So a compromised page cannot simply skip the check."),
    Scene(swap, "Helios starts, and Rust waits for it to sync.",
          "Only then does the new client replace the old one."),
    Scene(poll, "Back in the page, the poller asks for a block every second.",
          "In our run, 13 requests led to 4 table updates.",
          "A repeated hash never reaches the table."),
    Scene(latest, "Each request copies a pointer, then lets go of the lock.",
          "A slow network call never holds up another command."),
    Scene(budget, "If requests fail, a counter climbs. One success resets it.",
          "The 11th failure in a row stops polling, with a clear error."),
    Scene(table, "Finally, BlockTable picks a layout for each value.",
          "Its column step took a median of 4.6 microseconds in our run."),
    Scene(close, "That is the whole path, from one click to a checked block.", tail=2.8),
])
