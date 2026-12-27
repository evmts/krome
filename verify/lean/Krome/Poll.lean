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

/-- Emissions on the successful observations of a poll, including reorgs. -/
def changes : Option String → List String → List String
  | _, [] => []
  | previous, h :: t =>
    let obs := observe previous h
    if obs.2 then h :: changes obs.1 t else changes obs.1 t

theorem duplicate_in_trace (p : Option String) (h : String) (xs : List String) :
    changes p (h :: h :: xs) = changes p (h :: xs) := by
  simp [changes, observe]

theorem changed_then_restored (a b : String) (xs : List String) (hne : a ≠ b) :
    changes (some a) (b :: a :: xs) = b :: a :: changes (some a) xs := by
  simp [changes, observe, hne, Ne.symm hne]

theorem output_length (p : Option String) (xs : List String) :
    (changes p xs).length ≤ xs.length := by
  induction xs generalizing p with
  | nil => simp [changes]
  | cons h t ih =>
    have bound := ih (some h)
    by_cases same : p = some h
    · subst p
      simp [changes, observe]
      omega
    · simpa [changes, observe, same] using bound

/-- Deduplicating again at the UI boundary preserves the same stream. -/
theorem replay (p : Option String) (xs : List String) :
    changes p (changes p xs) = changes p xs := by
  induction xs generalizing p with
  | nil => rfl
  | cons h t ih =>
    by_cases same : p = some h
    · subst p
      simp [changes, observe, ih]
    · simp [changes, observe, same, ih]

/-- Retrying against a larger limit never makes a previously recoverable error terminal. -/
theorem extend_budget (prior budget extra : Nat) (retry : terminal prior budget = false) :
    terminal prior (budget + extra) = false := by
  simp only [terminal, decide_eq_false_iff_not] at *
  omega

end Krome.Poll
