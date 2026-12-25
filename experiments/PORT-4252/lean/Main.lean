import Live
open Live

def phases : List Phase := [.fetching, .waiting, .stopped, .failed]
def classes : List Cls := [.same, .changed, .error, .wake, .cancel, .stale]

def phaseIx : Phase → Nat
  | .fetching => 0 | .waiting => 1 | .stopped => 2 | .failed => 3

/-- Flat table, indexed by phase, failures 0..limit+1, live, class. Each cell is
    `[phase, failures, live, emit]`. -/
def table (limit : Nat) : String :=
  let bit (b : Bool) := if b then 1 else 0
  let cells := phases.flatMap fun p => (List.range (limit + 2)).flatMap fun f =>
    [false, true].flatMap fun l => classes.map fun c =>
      let a := act limit ⟨p, f, l⟩ c
      s!"[{phaseIx a.next.phase},{a.next.failures},{bit a.next.live},{bit a.emit}]"
  "{\"limit\":" ++ toString limit ++ ",\"cells\":[" ++ ",".intercalate cells ++ "]}"

/-- Trace letters. a/b: reply with that head. x: error. d: deadline. w: wake.
    A/D/W: the same with an old ticket. c: cancel. -/
def event (s : State Char) : Char → Event Char
  | 'x' => .error s.ticket
  | 'd' => .deadline s.ticket
  | 'w' => .wake s.ticket
  | 'c' => .cancel
  | 'A' => .ok (s.ticket + 1) 'z'
  | 'D' => .deadline (s.ticket + 1)
  | 'W' => .wake (s.ticket + 1)
  | h => .ok s.ticket h

def trace (limit : Nat) (line : String) : String := Id.run do
  let mut s : State Char := init
  let mut shown := ""
  for c in line.toList do
    let (next, out) := step limit s (event s c)
    s := next
    if let some h := out then shown := shown.push h
  return s!"{shown},{phaseIx s.ctl.phase},{s.ctl.failures},{s.ctl.live},{s.ticket}"

def main (args : List String) : IO UInt32 := do
  match args with
  | ["table", l] => IO.println (table l.toNat!); return 0
  | ["trace", l] =>
    let input ← (← IO.getStdin).readToEnd
    for line in input.splitOn "\n" do IO.println (trace l.toNat! line)
    return 0
  | _ => IO.eprintln "usage: liveModel table|trace LIMIT"; return 2
