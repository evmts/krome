"""Breaks the Lean model one rule at a time; the proofs must stop building.

usage: python3 model-controls.py EMPTY_WORK_DIR   (lake on PATH)
"""
import pathlib, shutil, subprocess, sys

here = pathlib.Path(__file__).resolve().parent
root = here.parents[2]
work = pathlib.Path(sys.argv[1]).resolve()
RULES = [
    ("unchanged", "", ""),
    ("late replies accepted", "| .ok t h => if t ≠ s.ticket then .stale else if", "| .ok _ h => if"),
    ("success keeps failure count", "⟨⟨.waiting, 0, true⟩, true⟩", "⟨⟨.waiting, c.failures, true⟩, true⟩"),
    ("error keeps live", "else ⟨⟨.waiting, c.failures + 1, false⟩, false⟩", "else ⟨⟨.waiting, c.failures + 1, c.live⟩, false⟩"),
    ("budget off by one", "c.failures + 1 > limit", "c.failures > limit"),
    ("duplicates shown", ".same => if c.phase = .fetching then ⟨⟨.waiting, 0, true⟩, false⟩", ".same => if c.phase = .fetching then ⟨⟨.waiting, 0, true⟩, true⟩"),
    ("cancel ignored while waiting", "| .cancel => if c.phase.active", "| .cancel => if c.phase = .fetching"),
]
ok = True
for i, (name, old, new) in enumerate(RULES):
    tree = work / str(i)
    skip = shutil.ignore_patterns(".lake")
    shutil.copytree(root / "verify/lean", tree / "verify/lean", ignore=skip)
    shutil.copytree(here.parent / "lean", tree / "experiments/PORT-4252/lean", ignore=skip)
    model = tree / "experiments/PORT-4252/lean/Live/Model.lean"
    text = model.read_text()
    if old:
        assert text.count(old) == 1, (name, text.count(old))
        model.write_text(text.replace(old, new))
    run = subprocess.run(["lake", "build", "Live"], cwd=model.parents[1], capture_output=True, text=True)
    built = run.returncode == 0
    in_proofs = "error: Live/Proofs.lean" in run.stdout + run.stderr
    good = built if not old else in_proofs
    ok &= good
    print(f"{'ok  ' if good else 'FAIL'} {name}: {'proofs build' if built else 'proofs rejected' if in_proofs else 'other build error'}")
sys.exit(0 if ok else 1)
