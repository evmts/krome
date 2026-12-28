"""Render entry point.

python3 render.py all --out DIR            render the three MP4 files
python3 render.py state --frame 12.5 --out DIR   write one PNG preview
python3 render.py captions                 rewrite captions/*.vtt
"""
import argparse
import importlib
import pathlib
import subprocess

from kit import FPS, H, HERE, W

NAMES = ("state", "product", "engineering")


def load(name):
    return importlib.import_module(name).VIDEO


def write_captions(video):
    (HERE / "captions" / f"{video.name}.vtt").write_text(video.vtt())


def encode(video, out):
    target = out / f"krome-{video.name}.mp4"
    command = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
               "-r", str(FPS), "-i", "-", "-an", "-c:v", "libx264", "-threads", "1", "-preset", "medium", "-crf", "17",
               "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709",
               "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", "-metadata", f"title={video.title}", str(target)]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as process:
        for i in range(video.frames):
            process.stdin.write(video.render(i / FPS).finish().tobytes())
        process.stdin.close()
        if process.wait():
            raise SystemExit("ffmpeg failed")
    print(f"{target.name}: {video.frames} frames, {video.length:.2f} s")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("what", choices=(*NAMES, "all", "captions"))
    parser.add_argument("--out", type=pathlib.Path, default=HERE / "out")
    parser.add_argument("--frame", type=float, action="append", help="preview second, repeatable")
    args = parser.parse_args()
    for name in NAMES if args.what in ("all", "captions") else (args.what,):
        video = load(name)
        if args.what == "captions":
            write_captions(video)
            continue
        args.out.mkdir(parents=True, exist_ok=True)
        if args.frame:
            for t in args.frame:
                video.render(t).finish().save(args.out / f"{name}-{t:06.2f}.png")
        else:
            write_captions(video)
            encode(video, args.out)


if __name__ == "__main__":
    main()
