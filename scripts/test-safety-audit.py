"""Exercise the audit on a disposable copy, including invalid reviews."""
from hashlib import sha256
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


class AuditTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.script = self.root / "scripts/check-safety-audit.py"
        self.script.parent.mkdir()
        shutil.copyfile(Path(__file__).with_name(self.script.name), self.script)
        self.source = self.root / "src-tauri/src/main.rs"
        self.source.parent.mkdir(parents=True)
        self.source.write_bytes(b"")
        self.review = self.root / "SAFETY.md"
        extra_rows = []
        for name in ("src-tauri/build.rs", "src-tauri/tauri.conf.json", "src/lib/rust-bridge.ts"):
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"")
            extra_rows.append(name)
        digest = sha256(b"").hexdigest()
        self.row = f"| `src-tauri/src/main.rs` | `{digest}` | [ARG] Justification |"
        rows = [self.row.replace("src-tauri/src/main.rs", name) for name in extra_rows]
        self.review.write_text("\n".join(rows + [self.row]) + "\n")

    def check(self, status, message):
        result = subprocess.run([sys.executable, self.script], cwd=self.root.parent,
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, status, result.stderr)
        self.assertIn(message, result.stdout + result.stderr)

    def test_audited_then_changed(self):
        self.check(0, "zero drift")
        self.source.write_bytes(b"changed")
        self.check(1, "src-tauri/src/main.rs")

    def test_extensionless_capability(self):
        policy = self.root / "src-tauri/capabilities/default"
        policy.parent.mkdir()
        policy.touch()
        self.check(1, "default: missing review")

    def test_duplicate(self):
        with self.review.open("a") as stream:
            stream.write("  " + self.row + "\n")
        self.check(1, "duplicate review")

    def test_missing_rationale(self):
        self.review.write_text(self.review.read_text().replace("Justification", " "))
        self.check(1, "SAFETY.md:")


if __name__ == "__main__":
    unittest.main()
