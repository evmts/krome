namespace Krome.Poll

-- A successful fetch replaces the previous head even when it emits nothing.
def observe (previous : Option String) (head : String) : Option String × Bool :=
  (some head, decide (previous ≠ some head))

theorem duplicate_suppressed (previous : Option String) (head : String) :
    (observe (observe previous head).1 head).2 = false := by simp [observe]

theorem first_emitted (head : String) : (observe none head).2 = true := by simp [observe]

def terminal (priorFailures budget : Nat) : Bool := decide (priorFailures + 1 > budget)

theorem budget_exact (priorFailures budget : Nat) :
    terminal priorFailures budget = true ↔ priorFailures ≥ budget := by
  simp only [terminal, decide_eq_true_eq]
  omega

end Krome.Poll
