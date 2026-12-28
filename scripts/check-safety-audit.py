"""Every native source, IPC policy and configuration file needs a reviewed digest."""
from pathlib import Path
import hashlib
import re

root = Path(__file__).resolve().parents[1]
native = root / "src-tauri"
paths = {*native.glob("src/**/*.rs"), *(p for p in native.glob("capabilities/**/*") if p.is_file()),
         native / "build.rs", native / "tauri.conf.json", root / "src/lib/rust-bridge.ts"}
actual = {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
row = re.compile(r"\| `([^`]+)` \| `([0-9a-f]{64})` \| \[(?:FV|TEST|FUZZ|ARG)\] (.+) \|")
rows = {}
for number, line in enumerate((root / "SAFETY.md").read_text().splitlines(), 1):
    if not re.match(r"\s*\|\s*`", line):
        continue
    match = row.fullmatch(line.strip())
    if not match or not match[3].strip():
        raise SystemExit(f"SAFETY.md:{number}: invalid digest, tier or evidence: {line}")
    path, digest, _ = match.groups()
    if path in rows:
        raise SystemExit(f"SAFETY.md:{number}: duplicate review for {path}")
    rows[path] = digest
if not actual:
    raise SystemExit("No production sources found")
drift = [f"{path}: " + ("missing review" if path not in rows else
                        "obsolete review" if path not in actual else "digest changed")
         for path in sorted(actual.keys() | rows.keys()) if actual.get(path) != rows.get(path)]
if drift:
    raise SystemExit("\n".join(drift))
print(f"{len(rows)} reviewed files, zero drift")
