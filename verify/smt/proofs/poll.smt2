(set-logic QF_LIA)
(declare-const failures Int)
(declare-const limit Int)
(assert (and (>= failures 0) (>= limit 0)))
(check-sat)
; Runtime increments before testing the limit.
(assert (distinct (> (+ failures 1) limit) (>= failures limit)))
(check-sat)
