"""Check model/source bindings and require both a witness and a refutation per file."""
import argparse
import hashlib
import json
from pathlib import Path, PurePath
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def binding_key(proof: PurePath, root: PurePath) -> str:
    return proof.relative_to(root).as_posix()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="check reviewed model bindings only")
    args = parser.parse_args()
    pins = json.loads((HERE / "model_pins.json").read_text())
    proofs = set((HERE / "proofs").glob("*.smt2"))
    if not proofs or {path.name for path in proofs} != set(pins):
        raise SystemExit("proof inventory drift")
    for proof in sorted(proofs):
        bindings = pins[proof.name]
        if not bindings or binding_key(proof, ROOT) not in bindings or len(bindings) < 2:
            raise SystemExit(f"incomplete bindings for {proof}")
        for relative, digest in bindings.items():
            if hashlib.sha256((ROOT / relative).read_bytes()).hexdigest() != digest:
                raise SystemExit(f"{proof.name}: review drift in {relative}")
        if not args.check:
            run = subprocess.run(["z3", "-T:10", str(proof)], capture_output=True, text=True, check=True)
            if run.stdout.splitlines() != ["sat", "unsat"] or run.stderr:
                raise SystemExit(f"{proof.name}: unexpected solver response {run.stdout} {run.stderr}")
        print(proof.name, "pins OK" if args.check else "sat / unsat")


if __name__ == "__main__":
    main()
