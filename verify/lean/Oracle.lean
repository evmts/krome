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

-- ! is a failed fetch, . a sleep, and X a terminal failure.
def traceRetries (line : String) (budget : Nat) : String := Id.run do
  let mut previous : Option String := none
  let mut failures := 0
  let mut events := ""
  for c in line.toList do
    if c == '!' then
      if Krome.Poll.terminal failures budget then return events.push 'X'
      failures := failures + 1
      events := events.push '!'
    else
      failures := 0
      let (next, changed) := Krome.Poll.observe previous (String.singleton c)
      if changed then events := events.push c
      previous := next
    events := events.push '.'
  return events

def main (args : List String) : IO Unit := do
  match args with
  | "--budget" :: n :: lines =>
    let some budget := n.toNat? | throw (IO.userError "invalid failure budget")
    for line in lines do IO.println (traceRetries line budget)
  | lines =>
    for line in lines do IO.println (traceHeads line)
