import json
from pathlib import PurePosixPath, PureWindowsPath
import unittest

from run_smt_suite import HERE, binding_key


class BindingPaths(unittest.TestCase):
    def test_both_path_flavors_match_the_pinned_inventory(self):
        pins = json.loads((HERE / "model_pins.json").read_text())
        for root in (PureWindowsPath("C:/krome"), PurePosixPath("/krome")):
            for name, bindings in pins.items():
                with self.subTest(root=root, proof=name):
                    proof = root / "verify" / "smt" / "proofs" / name
                    self.assertIn(binding_key(proof, root), bindings)
