import Krome.Config

open Krome.Config

-- Enumerate the abstract choices independently of the URL parser.
def main : IO Unit := do
  for chain in [0, 1, 2, 11155111] do
    for execution in [false, true] do
      for consensus in [none, some false, some true] do
        let label := consensus.map toString |>.getD "omitted"
        IO.println s!"{chain} {execution} {label} {startAllowed chain execution consensus}"
