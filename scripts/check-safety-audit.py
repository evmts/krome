"""Every native source, IPC policy and configuration file needs a reviewed digest."""
from pathlib import Path
import hashlib
import re

root = Path(__file__).resolve().parents[1]
native = root / "src-tauri"
paths = {*native.glob("src/**/*.rs"), *native.glob("capabilities/**/*.*"),
         native / "build.rs", native / "tauri.conf.json", root / "src/lib/rust-bridge.ts"}
actual = {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
rows = re.findall(r"^\| `([^\x60]+)` \| `([0-9a-f]{64})` \| \[(?:FV|TEST|FUZZ|ARG)\] .+ \|$",
                  (root / "SAFETY.md").read_text(), re.M)
if len(rows) != len(dict(rows)) or dict(rows) != actual:
    raise SystemExit("Safety inventory drift: " + ", ".join(sorted(
        k for k in actual.keys() | dict(rows).keys() if dict(rows).get(k) != actual.get(k))))
print(f"{len(rows)} reviewed files, zero drift")
