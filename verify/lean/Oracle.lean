import Krome.Poll

-- Each character is a successful fetch of one synthetic head. Emit changed heads.
def traceHeads (line : String) : String := Id.run do
  let mut previous : Option String := none
  let mut emitted := ""
  for c in line.toList do
    let head := String.singleton c
    let (next, changed) := Krome.Poll.observe previous head
    if changed then emitted := emitted ++ head
    previous := next
  return emitted

def main (args : List String) : IO Unit := do
  for line in args do
    IO.println (traceHeads line)
