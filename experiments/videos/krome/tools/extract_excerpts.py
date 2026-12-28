"""Copy the short code excerpts shown on screen out of a krome checkout.

Usage: python3 extract_excerpts.py <krome checkout> <out.json>
"""
import json
import pathlib
import sys

RANGES = {
    "validate": ("src/lib/helios-config.ts", 40, 42),
    "bridge": ("src/lib/rust-bridge.ts", 24, 26),
    "gates": ("src-tauri/src/helios.rs", 97, 99),
    "swap": ("src-tauri/src/helios.rs", 113, 123),
    "latest": ("src-tauri/src/helios.rs", 127, 134),
    "poll": ("src/lib/block-poller.ts", 54, 59),
    "budget": ("src/lib/block-poller.ts", 61, 67),
    "classify": ("src/lib/block-format.ts", 14, 19),
}


def extract(root):
    result = {}
    for key, (path, first, last) in RANGES.items():
        lines = (pathlib.Path(root) / path).read_text().splitlines()[first - 1:last]
        indent = min(len(line) - len(line.lstrip()) for line in lines if line.strip())
        result[key] = {"path": path, "first": first, "lines": [line[indent:] for line in lines]}
    return result


if __name__ == "__main__":
    with open(sys.argv[2], "w") as handle:
        json.dump(extract(sys.argv[1]), handle, indent=1)
        handle.write("\n")
