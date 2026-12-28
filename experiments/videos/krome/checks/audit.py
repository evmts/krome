"""Layout, caption and excerpt checks. Exits non-zero on any problem.

python3 checks/audit.py [--checkout KROME_DIR] [--videos MP4_DIR] [names...]
"""
import argparse
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
from extract_excerpts import extract  # noqa: E402
from kit import FPS, STAGE_BOTTOM, data, wrap  # noqa: E402
from render import NAMES, load  # noqa: E402


def layout(video, step=0.5):
    """Text must stay in the safe area, inside its limit, and off other text."""
    found = {}
    t = 0.0
    while t < video.length:
        boxes = video.render(t, audit=True).boxes
        for i, (text, (x0, y0, x1, y1), limit, alpha) in enumerate(boxes):
            in_caption = y0 > STAGE_BOTTOM
            if x0 < 40 or x1 > 1240 or y0 < 16 or (not in_caption and y1 > STAGE_BOTTOM) or y1 > 716:
                found.setdefault(f"outside safe area: {text}", t)
            if limit and x1 - x0 > limit + 1:
                found.setdefault(f"wider than {limit}: {text}", t)
            for other, (a0, b0, a1, b1), _, beta in boxes[i + 1:]:
                if min(alpha, beta) > 0.3 and min(x1, a1) - max(x0, a0) > 1 and min(y1, b1) - max(y0, b0) > 1:
                    found.setdefault(f"overlap: {text} / {other}", t)
        t += step
    return [f"{video.name} {when:.1f}s {what}" for what, when in found.items()]


def captions(video):
    problems = []
    cues = list(video.cues())
    if not 45 <= video.length <= 90:
        problems.append(f"length {video.length:.1f}s outside 45 to 90 s")
    if abs(cues[0][0]) > 1e-6 or abs(cues[-1][1] - video.length) > 1e-6:
        problems.append("captions do not cover the whole video")
    for (a, b, text), following in zip(cues, cues[1:] + [None]):
        if following and abs(b - following[0]) > 1e-6:
            problems.append(f"caption gap after: {text}")
        if len(text) / (b - a) > 17:
            problems.append(f"caption too fast: {text}")
        if len(wrap(text, 1080, "body", 29)) > 2:
            problems.append(f"caption over two lines: {text}")
    if (ROOT / "captions" / f"{video.name}.vtt").read_text() != video.vtt():
        problems.append("sidecar VTT is stale")
    return [f"{video.name} {p}" for p in problems]


def movie(video, folder):
    path = folder / f"krome-{video.name}.mp4"
    probe = json.loads(subprocess.run(
        ["ffprobe", "-v", "error", "-count_packets", "-show_streams", "-show_format", "-of", "json", str(path)],
        check=True, capture_output=True, text=True).stdout)
    problems = []
    streams = probe["streams"]
    if [s["codec_type"] for s in streams] != ["video"]:
        problems.append("expected exactly one video stream and no audio")
    v = streams[0]
    if (v["width"], v["height"], v["r_frame_rate"]) != (1280, 720, f"{FPS}/1"):
        problems.append("wrong size or frame rate")
    if (v.get("color_space"), v.get("pix_fmt")) != ("bt709", "yuv420p"):
        problems.append("expected BT.709 yuv420p")
    if int(v["nb_read_packets"]) != video.frames:
        problems.append(f"{v['nb_read_packets']} frames, expected {video.frames}")
    if abs(float(probe["format"]["duration"]) - video.length) > 0.05:
        problems.append("duration differs from the caption timeline")
    subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-threads", "1", "-i", str(path), "-f", "null", "-"], check=True)
    print(f"{path.name}: {float(probe['format']['duration']):.2f} s, {v['nb_read_packets']} frames, "
          f"{v['codec_name']}, {len(streams)} stream, {path.stat().st_size / 1e6:.1f} MB, decodes cleanly")
    return [f"{video.name} {p}" for p in problems]


def facts():
    """Figures spoken in captions must equal the collected data."""
    state, run = data("state"), data("run")
    polls = [c for c in run["success"]["calls"] if c["cmd"] == "get_latest_block"]
    heads = [u for u in run["success"]["ui"] if u["rows"]]
    failed = [c for c in run["outage"]["calls"] if c["cmd"] == "get_latest_block"]
    early = sum(n for m, n in state["commits_by_month"].items() if m < "2026")
    expected = {
        "602-day gap": state["longest_gap"]["days"] == 602,
        "43 commits, 31 early, 12 late": (state["commits"], early, state["commits"] - early) == (43, 31, 12),
        "29 by one of five authors": state["commits_per_author_name"][0] == 29 and len(state["commits_per_author_name"]) == 5,
        "five refs, all in main": state["pull_refs"] == state["pull_refs_contained_in_main"] == 5,
        "1 to 11 test files": state["test_files"] == {"before_gap": 1, "head": 11},
        "13 polls, 4 table updates": (len(polls), len(heads)) == (13, 4),
        "table update at each new hash": len({c["result"] for c in polls}) == 4,
        "11 failures stop polling": len(failed) == 11 and "11 times in a row" in run["outage"]["ui"][-1]["status"],
        "rejected input makes no calls": run["rejected"]["calls"] == [],
        "one of four inputs accepted": [v["output"]["ok"] for v in run["validation"]] == [True, False, False, False],
        "column medians 4.6 and 12.4": [round(r["median"], 1) for r in data("bench")["results"]] == [4.6, 12.4],
    }
    return [f"fact does not match data: {name}" for name, ok in expected.items() if not ok]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("names", nargs="*", default=NAMES)
    parser.add_argument("--checkout", type=pathlib.Path)
    parser.add_argument("--videos", type=pathlib.Path)
    args = parser.parse_args()
    problems = facts()
    if args.checkout and extract(args.checkout) != data("excerpts"):
        problems.append("excerpts differ from the checkout")
    for name in args.names:
        video = load(name)
        print(f"{name}: {video.length:.2f} s, {len(list(video.cues()))} captions")
        problems += layout(video) + captions(video)
        if args.videos:
            problems += movie(video, args.videos)
    print("\n".join(problems) or "all checks passed")
    return bool(problems)


if __name__ == "__main__":
    sys.exit(main())
