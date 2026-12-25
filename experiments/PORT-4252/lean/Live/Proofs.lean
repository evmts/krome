import Live.Model
import Krome.Poll

namespace Live
variable {α : Type} [DecidableEq α]

/-- A late answer to an abandoned request changes nothing and shows nothing. -/
theorem late_reply_ignored (limit : Nat) (s : State α) (t : Nat) (h : α)
    (late : t ≠ s.ticket) : step limit s (.ok t h) = (s, none) := by
  obtain ⟨⟨p, f, l⟩, t', sh⟩ := s
  have late : t ≠ t' := late
  cases p <;> simp [step, classify, act, late]

/-- After cancel or terminal failure, no event changes the state or shows a head. -/
theorem ended_absorbs (limit : Nat) (s : State α) (e : Event α)
    (ended : s.ctl.phase.active = false) : step limit s e = (s, none) := by
  obtain ⟨⟨p, f, l⟩, t, sh⟩ := s
  cases p <;> simp [Phase.active] at ended <;>
    cases e <;> simp [step, act, classify, Phase.active] <;> grind

theorem ended_run (limit : Nat) (s : State α) (es : List (Event α))
    (ended : s.ctl.phase.active = false) : run limit s es = (s, []) := by
  induction es with
  | nil => rfl
  | cons e es ih => simp [run, ended_absorbs limit s e ended, ih]

/-- Nothing is shown after a cancel, whatever arrives later. -/
theorem nothing_after_cancel (limit : Nat) (s : State α) (es : List (Event α)) :
    (run limit s (.cancel :: es)).2 = [] := by
  have ended : (step limit s .cancel).1.ctl.phase.active = false := by
    obtain ⟨⟨p, f, l⟩, t, sh⟩ := s
    cases p <;> simp [step, act, classify, Phase.active]
  have quiet : (step limit s .cancel).2 = none := rfl
  simp [run, ended_run limit _ es ended, quiet]

/-- What "live" promises, plus the failure budget. -/
def Good (limit : Nat) (s : State α) : Prop :=
  (s.ctl.live = true → s.ctl.phase.active = true ∧ s.ctl.failures = 0 ∧ s.shown.isSome) ∧
  (s.ctl.phase.active = true → s.ctl.failures ≤ limit) ∧
  (s.ctl.phase = .failed → s.ctl.failures = limit + 1) ∧
  s.ctl.failures ≤ limit + 1

theorem step_good (limit : Nat) (s : State α) (e : Event α) (g : Good limit s) :
    Good limit (step limit s e).1 := by
  obtain ⟨⟨p, f, l⟩, t, sh⟩ := s
  cases p <;> cases e <;> simp only [Good, step, act, classify, Phase.active] at * <;>
    (repeat' split) <;> simp_all <;> grind

theorem run_good (limit : Nat) (s : State α) (es : List (Event α)) (g : Good limit s) :
    Good limit (run limit s es).1 := by
  induction es generalizing s with
  | nil => exact g
  | cons e es ih => exact ih _ (step_good limit s e g)

/-- Every reachable state satisfies `Good`. -/
theorem reachable_good (limit : Nat) (es : List (Event α)) :
    Good limit (run limit (init : State α) es).1 :=
  run_good limit _ es (by simp [Good, init, Phase.active])

/-- The exported table covers failures 0..limit+1, which is every reachable value. -/
theorem table_covers_reachable (limit : Nat) (es : List (Event α)) :
    (run limit (init : State α) es).1.ctl.failures ≤ limit + 1 :=
  (reachable_good limit es).2.2.2

/-- An error or deadline for the current request always clears "live". -/
theorem failure_clears_live (limit : Nat) (s : State α)
    (fetching : s.ctl.phase = .fetching) :
    (step limit s (.error s.ticket)).1.ctl.live = false ∧
    (step limit s (.deadline s.ticket)).1.ctl.live = false := by
  simp only [step, act, classify, fetching]
  grind

/-- No two consecutive shown heads are equal, across any errors and late replies. -/
def NoRepeat : Option α → List α → Prop
  | _, [] => True
  | prev, h :: hs => prev ≠ some h ∧ NoRepeat (some h) hs

theorem shown_no_repeat (limit : Nat) (s : State α) (es : List (Event α)) :
    NoRepeat s.shown (run limit s es).2 := by
  induction es generalizing s with
  | nil => trivial
  | cons e es ih =>
    have rest := ih (step limit s e).1
    simp only [run]
    cases out : (step limit s e).2 with
    | none =>
      have keep : (step limit s e).1.shown = s.shown := by
        simp only [step] at out ⊢; simp [out]
      simpa [keep] using rest
    | some h =>
      have set : (step limit s e).1.shown = some h := by
        simp only [step] at out ⊢; simp [out]
      have fresh : s.shown ≠ some h := by
        obtain ⟨⟨p, f, l⟩, t, sh⟩ := s
        cases e <;> simp only [step, act, classify] at out <;> grind
      simpa [NoRepeat, set, fresh] using rest

/-- The emit decision is exactly the maintained `Krome.Poll.observe`. -/
theorem agrees_with_observe (limit : Nat) (s : State String) (h : String)
    (fetching : s.ctl.phase = .fetching) :
    let r := step limit s (.ok s.ticket h)
    (r.1.shown, r.2.isSome) = Krome.Poll.observe s.shown h := by
  simp only [step, act, classify, fetching, Krome.Poll.observe]
  by_cases same : s.shown = some h <;> simp [same]

/-- Giving up is exactly the maintained `Krome.Poll.terminal`. -/
theorem agrees_with_terminal (limit : Nat) (s : State α)
    (fetching : s.ctl.phase = .fetching) :
    (step limit s (.error s.ticket)).1.ctl.phase = .failed ↔
      Krome.Poll.terminal s.ctl.failures limit = true := by
  simp only [step, act, classify, fetching, Krome.Poll.terminal]
  by_cases over : s.ctl.failures + 1 > limit <;> simp [over]

end Live
