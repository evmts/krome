namespace Krome.Config

-- Parser success, HTTP(S) scheme, and explicit authority are separate inputs.
def endpoint (parsed http authority : Bool) := parsed && http && authority
def startAllowed (chain : Nat) (execution : Bool) (consensus : Option Bool) :=
  decide (chain = 1) && execution && consensus.getD true

theorem rejects_missing_authority (p h : Bool) : endpoint p h false = false := by
  simp [endpoint]

theorem accepted_chain (chain : Nat) (e : Bool) (c : Option Bool)
    (ok : startAllowed chain e c = true) : chain = 1 := by
  by_cases good : chain = 1
  · exact good
  · simp [startAllowed, good] at ok

example : startAllowed 1 (endpoint true true true) none = true := rfl

theorem explicit_consensus_false_denies_start (chain : Nat) (execution : Bool) :
    startAllowed chain execution (some false) = false := by
  simp [startAllowed]

end Krome.Config
