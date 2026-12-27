import Krome.Config

open Krome.Config

-- Vary each endpoint prerequisite independently before deciding startup.
-- The TypeScript harness supplies concrete URLs for these abstract classes.
def endpoints : List (String × Bool) :=
  [("valid", endpoint true true true),
   ("malformed", endpoint false true true),
   ("otherScheme", endpoint true false true),
   ("noAuthority", endpoint true true false)]

def main : IO Unit := do
  let optional := ("omitted", none) :: endpoints.map fun (label, ok) => (label, some ok)
  for chain in [0, 1, 2, 11155111] do
    for (rpc, execution) in endpoints do
      for (label, consensus) in optional do
        IO.println s!"{chain} {rpc} {label} {startAllowed chain execution consensus}"
