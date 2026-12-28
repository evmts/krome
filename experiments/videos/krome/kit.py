"""Drawing kit: supersampled frames, eased motion, captions and a layout audit."""
import functools
import json
import pathlib
import re

from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).resolve().parent
W, H, FPS, S = 1280, 720, 24, 2
STAGE_BOTTOM = 624  # captions own everything below

# Neutrals and teal come from Krome's own stylesheet (src/routes/+page.svelte).
PAPER, INK, TEAL, EDGE, WASH = "#f6f9fb", "#102e40", "#006778", "#d1dfe7", "#e4f1f4"
WHITE, MUTED, SLATE = "#ffffff", "#536775", "#8097a6"
BLUE, RUST, RUST_WASH = "#0080a8", "#c2502f", "#fbeae4"

FONT_DIR = pathlib.Path("/usr/share/fonts/truetype")
FONTS = {
    "body": "crosextra/Carlito-Regular.ttf",
    "bold": "crosextra/Carlito-Bold.ttf",
    "mono": "jetbrains-mono/JetBrainsMono-Regular.ttf",
    "monob": "jetbrains-mono/JetBrainsMono-Bold.ttf",
}


def data(name):
    return json.loads((HERE / "data" / f"{name}.json").read_text())


@functools.lru_cache(None)
def font(name, size):
    # Basic layout keeps code literal: no ligatures for !== or =>.
    return ImageFont.truetype(str(FONT_DIR / FONTS[name]), round(size * S), layout_engine=ImageFont.Layout.BASIC)


@functools.lru_cache(None)
def rgb(value):
    return tuple(int(value[i:i + 2], 16) for i in (1, 3, 5))


def mix(a, b, p):
    """Blend from a to b as p goes from 0 to 1."""
    return tuple(round(x + (y - x) * p) for x, y in zip(rgb(a), rgb(b)))


def ease(t, start=0.0, length=0.5):
    """Cubic ease-out progress of t through [start, start + length]."""
    p = min(1.0, max(0.0, (t - start) / length))
    return 1 - (1 - p) ** 3


def width(text, name="body", size=24):
    return font(name, size).getlength(text) / S


def wrap(text, limit, name="body", size=24):
    lines = [""]
    for word in text.split():
        candidate = f"{lines[-1]} {word}".strip()
        if lines[-1] and width(candidate, name, size) > limit:
            lines.append(word)
        else:
            lines[-1] = candidate
    return lines


class Frame:
    def __init__(self, audit=False):
        self.image = Image.new("RGB", (W * S, H * S), PAPER)
        self.draw = ImageDraw.Draw(self.image)
        self.boxes = [] if audit else None

    def text(self, x, y, text, name="body", size=24, color=INK, a=1.0, on=PAPER, anchor="ls", limit=None):
        """Text on its baseline. `limit` is the width the text must fit in."""
        if a <= 0.02 or not text:
            return
        self.draw.text((x * S, y * S), text, font=font(name, size), fill=mix(on, color, a), anchor=anchor)
        if self.boxes is not None:
            box = self.draw.textbbox((x * S, y * S), text, font=font(name, size), anchor=anchor)
            self.boxes.append((text, tuple(v / S for v in box), limit, a))

    def para(self, x, y, text, limit, size=24, name="body", leading=1.28, **kw):
        for i, line in enumerate(wrap(text, limit, name, size)):
            self.text(x, y + i * size * leading, line, name, size, **kw)

    def rect(self, x, y, w, h, fill=None, edge=None, r=0, line=1.5, a=1.0, on=PAPER):
        if a <= 0.02 or w <= 0 or h <= 0:
            return
        r = min(r, w / 2, h / 2)
        self.draw.rounded_rectangle(
            [x * S, y * S, (x + w) * S - 1, (y + h) * S - 1], r * S,
            fill=mix(on, fill, a) if fill else None,
            outline=mix(on, edge, a) if edge else None, width=round(line * S))

    def line(self, points, color=EDGE, w=2, a=1.0, on=PAPER):
        if a > 0.02:
            self.draw.line([(x * S, y * S) for x, y in points], fill=mix(on, color, a), width=round(w * S), joint="curve")

    def dot(self, x, y, r, fill=None, edge=None, line=2, a=1.0, on=PAPER):
        if a > 0.02 and r > 0:
            self.draw.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S],
                              fill=mix(on, fill, a) if fill else None,
                              outline=mix(on, edge, a) if edge else None, width=round(line * S))

    def arrow(self, points, color=SLATE, w=2, a=1.0, on=PAPER, head=8):
        """Polyline with a head. The last segment must be axis-aligned."""
        (x0, y0), (x1, y1) = points[-2:]
        dx, dy = (x1 > x0) - (x1 < x0), (y1 > y0) - (y1 < y0)
        self.line(points[:-1] + [(x1 - dx * head, y1 - dy * head)], color, w, a, on)
        if a > 0.02:
            wing = head * 0.62
            tri = [(x1, y1), (x1 - dx * head - dy * wing, y1 - dy * head - dx * wing),
                   (x1 - dx * head + dy * wing, y1 - dy * head + dx * wing)]
            self.draw.polygon([(x * S, y * S) for x, y in tri], fill=mix(on, color, a))

    def bar(self, x, y, w, h, color, r=4, a=1.0, on=PAPER, up=False):
        """A bar rounded only at its data end."""
        if w < 2 or h < 2 or a <= 0.02:
            return
        r = min(r, w / 2, h / 2)
        corners = (True, True, False, False) if up else (False, True, True, False)
        self.draw.rounded_rectangle([x * S, y * S, (x + w) * S - 1, (y + h) * S - 1], r * S,
                                    fill=mix(on, color, a), corners=corners)

    def fade(self, p):
        """Fade the whole stage in from paper."""
        if p < 0.995:
            self.image = Image.blend(Image.new("RGB", self.image.size, PAPER), self.image, p)
            self.draw = ImageDraw.Draw(self.image)

    def caption(self, text):
        self.draw.rectangle([0, 632 * S, W * S, H * S], fill=INK)
        lines = wrap(text, 1080, "body", 29)
        top = 676 + 10 - (len(lines) - 1) * 17
        for i, line in enumerate(lines):
            self.text(W / 2, top + i * 35, line, "body", 29, WHITE, on=INK, anchor="ms", limit=1080)

    def finish(self):
        return self.image.reduce(S)


# --- code -------------------------------------------------------------------

TOKENS = re.compile(
    r"(?P<comment>//.*|#.*)|(?P<string>\"[^\"]*\"|`[^`]*`)"
    r"|(?P<word>\b(?:const|let|async|await|return|if|throw|new|yield|every|pub|fn|mut|typeof|null|while)\b)|(?P<rest>.)")


def code(f, x, y, excerpt, size=19, a=1.0, limit=1100, focus=None, on=WHITE, w=None, reveal=None):
    """A code panel. Returns its bottom edge. `focus` dims lines outside a set."""
    lines = excerpt["lines"]
    step = size * 1.5
    height = len(lines) * step + 66
    f.rect(x, y, w or limit, height, on, EDGE, 10, a=a)
    f.text(x + 20, y + 28, excerpt["path"], "monob", 16, TEAL, a, on)
    f.text(x + (w or limit) - 20, y + 28, f"from line {excerpt['first']}", "body", 18, MUTED, a, on, "rs")
    advance = width("0", "mono", size)
    for i, line in enumerate(lines):
        shade = a * (1 if focus is None or i in focus else 0.42)
        if reveal is not None:
            shade *= ease(reveal, i * 0.09, 0.35)
        baseline = y + 66 + i * step
        if focus is not None and i in focus and a > 0.5:
            f.rect(x + 8, baseline - size * 1.08, 4, step, BLUE, a=a, on=on)
        column, run, kind = 0, "", None
        pieces = []
        for match in TOKENS.finditer(line):
            if match.lastgroup == "rest" and kind == "rest":
                pieces[-1][1] += match.group()
            else:
                pieces.append([match.lastgroup, match.group()])
            kind = match.lastgroup
        for kind, piece in pieces:
            color = {"comment": MUTED, "string": RUST, "word": TEAL}.get(kind, INK)
            name = "monob" if kind == "word" else "mono"
            if piece.strip():
                lead = len(piece) - len(piece.lstrip())
                f.text(x + 24 + (column + lead) * advance, baseline, piece.strip(), name, size, color, shade, on)
            column += len(piece)
        if f.boxes is not None and 24 + len(line) * advance > (w or limit) - 12:
            f.boxes.append((f"CODE OVERFLOW {line}", (0, 0, 9999, 10), None, 1))
    return y + height


def terminal(f, x, y, w, lines, a=1.0, size=20):
    """Lines are (kind, text, alpha); kind '$' is typed input, '' is output."""
    step = size * 1.65
    h = len(lines) * step + 34
    f.rect(x, y, w, h, INK, r=10, a=a)
    for i, (kind, text, shade) in enumerate(lines):
        base = y + 40 + i * step
        if kind == "$":
            f.text(x + 22, base, "$", "monob", size, "#7fc4d1", a * shade, INK)
            f.text(x + 46, base, text, "mono", size, WHITE, a * shade, INK, limit=w - 66)
        else:
            f.text(x + 46, base, text, "mono", size, "#b9d3dd", a * shade, INK, limit=w - 66)
    return y + h


def heading(f, text, t=9, y=84, size=42, x=64):
    f.text(x, y, text, "bold", size, INK, ease(t, 0, 0.4), limit=1280 - x - 64)


# --- timeline ---------------------------------------------------------------

class Scene:
    """A drawing function plus the captions that set its length."""

    def __init__(self, paint, *captions, tail=0.5):
        self.paint, self.captions = paint, captions
        self.lengths = [max(2.6, len(c) / 17.5 + 0.4) for c in captions]
        self.lengths[-1] += tail
        self.lengths = [round(n * FPS) / FPS for n in self.lengths]
        self.length = sum(self.lengths)

    def at(self, i):
        return sum(self.lengths[:i])


class Video:
    def __init__(self, name, title, scenes):
        self.name, self.title, self.scenes = name, title, scenes
        self.length = sum(s.length for s in scenes)
        self.frames = round(self.length * FPS)

    def cues(self):
        t = 0.0
        for scene in self.scenes:
            for text, length in zip(scene.captions, scene.lengths):
                yield t, t + length, text
                t += length

    def locate(self, t):
        start = 0.0
        for i, scene in enumerate(self.scenes):
            if t < start + scene.length - 1e-6 or i == len(self.scenes) - 1:
                return i, scene, t - start
            start += scene.length

    def render(self, t, audit=False):
        _, scene, local = self.locate(t)
        f = Frame(audit)
        scene.paint(f, local, scene)
        f.fade(min(ease(local, 0, 0.35), 1) if local < 0.35 and t > 0.4 else 1)
        f.caption(next(text for a, b, text in reversed(list(self.cues())) if a <= t + 1e-6))
        return f

    def vtt(self):
        def stamp(s):
            ms = round(s * 1000)
            return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02}.{ms % 1000:03}"
        blocks = [f"{i}\n{stamp(a)} --> {stamp(b)}\n" + "\n".join(wrap(text, 1080, "body", 29))
                  for i, (a, b, text) in enumerate(self.cues(), 1)]
        return "WEBVTT\n\n" + "\n\n".join(blocks) + "\n"


def sources(f, x, y, items, a=1.0, size=19, limit=1150):
    f.text(x, y, "Sources", "bold", 22, INK, a)
    for i, item in enumerate(items):
        f.text(x, y + 30 + i * 27, item, "body", size, MUTED, a, limit=limit)
