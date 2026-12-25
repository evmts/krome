/-!
Lifecycle of one head-polling session: replies, errors, reply deadlines, sleeps
and cancellation. Requests and sleeps carry a ticket, so an answer that arrives
after its deadline can be recognised.

`act` is the finite decision table that the TypeScript driver executes. `step` is
the model over real tickets and hashes; it takes every decision from `act`.
-/
namespace Live

inductive Phase | fetching | waiting | stopped | failed
  deriving DecidableEq, Repr

def Phase.active : Phase → Bool
  | .fetching | .waiting => true
  | _ => false

/-- What the driver observes, after comparing the ticket and the hash. -/
inductive Cls | same | changed | error | wake | cancel | stale
  deriving DecidableEq, Repr

/-- `live`: the most recent attempt succeeded and the session is running. -/
structure Ctl where
  phase : Phase
  failures : Nat
  live : Bool
  deriving DecidableEq, Repr

structure Act where
  next : Ctl
  emit : Bool
  deriving DecidableEq, Repr

def act (limit : Nat) (c : Ctl) : Cls → Act
  | .same => if c.phase = .fetching then ⟨⟨.waiting, 0, true⟩, false⟩ else ⟨c, false⟩
  | .changed => if c.phase = .fetching then ⟨⟨.waiting, 0, true⟩, true⟩ else ⟨c, false⟩
  | .error =>
    if c.phase = .fetching then
      if c.failures + 1 > limit then ⟨⟨.failed, c.failures + 1, false⟩, false⟩
      else ⟨⟨.waiting, c.failures + 1, false⟩, false⟩
    else ⟨c, false⟩
  | .wake => if c.phase = .waiting then ⟨{ c with phase := .fetching }, false⟩ else ⟨c, false⟩
  | .cancel => if c.phase.active then ⟨⟨.stopped, c.failures, false⟩, false⟩ else ⟨c, false⟩
  | .stale => ⟨c, false⟩

structure State (α : Type) where
  ctl : Ctl
  ticket : Nat
  shown : Option α

def init {α : Type} : State α := ⟨⟨.fetching, 0, false⟩, 0, none⟩

inductive Event (α : Type)
  | ok (ticket : Nat) (head : α)
  | error (ticket : Nat)
  /-- The reply deadline passed. Handled exactly like an error. -/
  | deadline (ticket : Nat)
  | wake (ticket : Nat)
  | cancel

variable {α : Type} [DecidableEq α]

def classify (s : State α) : Event α → Cls
  | .ok t h => if t ≠ s.ticket then .stale else if s.shown = some h then .same else .changed
  | .error t | .deadline t => if t ≠ s.ticket then .stale else .error
  | .wake t => if t ≠ s.ticket then .stale else .wake
  | .cancel => .cancel

/-- One event. Returns the head to show, if it changed. A new fetch takes a new ticket. -/
def step (limit : Nat) (s : State α) (e : Event α) : State α × Option α :=
  let a := act limit s.ctl (classify s e)
  let out := match e with
    | .ok _ h => if a.emit then some h else none
    | _ => none
  let ticket := if s.ctl.phase = .waiting ∧ a.next.phase = .fetching then s.ticket + 1 else s.ticket
  (⟨a.next, ticket, out.or s.shown⟩, out)

def run (limit : Nat) (s : State α) : List (Event α) → State α × List α
  | [] => (s, [])
  | e :: es =>
    let (s', o) := step limit s e
    let (s'', os) := run limit s' es
    (s'', o.toList ++ os)

end Live
