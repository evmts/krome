namespace Krome.Poll

-- A successful fetch replaces the previous head even when it emits nothing.
def observe (previous : Option String) (head : String) : Option String × Bool :=
  (some head, decide (previous ≠ some head))

theorem duplicate_suppressed (previous : Option String) (head : String) :
    (observe (observe previous head).1 head).2 = false := by simp [observe]

theorem first_emitted (head : String) : (observe none head).2 = true := by simp [observe]

/-- The last successful observation alone determines whether the next head is emitted. -/
theorem emitted_after_observation (previous : Option String) (last head : String) :
    (observe (observe previous last).1 head).2 = decide (head ≠ last) := by
  simp [observe, ne_comm]

def terminal (priorFailures budget : Nat) : Bool := decide (priorFailures + 1 > budget)

theorem budget_exact (priorFailures budget : Nat) :
    terminal priorFailures budget = true ↔ priorFailures ≥ budget := by
  simp only [terminal, decide_eq_true_eq]
  omega

theorem terminal_mono (priorFailures extra budget : Nat)
    (h : terminal priorFailures budget = true) :
    terminal (priorFailures + extra) budget = true := by
  rw [budget_exact] at h ⊢
  omega

end Krome.Poll
