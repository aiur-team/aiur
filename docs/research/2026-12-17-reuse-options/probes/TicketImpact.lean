-- BO-40 research model. A row is one distinct ticket in a validated snapshot.
-- Nat stands for a lossless identifier of a scoped, versioned milestone.
namespace Impact

structure Row where
  eligible : Bool
  unmet : List Nat

-- Reference observation. Recompute readiness after delivering only t.
def ready (r : Row) : Nat :=
  if r.eligible && r.unmet.isEmpty then 1 else 0

def deliver (t : Nat) (r : Row) : Row :=
  { r with unmet := r.unmet.filter (fun k => k != t) }

-- Candidate for one target. Duplicate edges to that target earn a single credit.
def credit (t : Nat) (r : Row) : Nat :=
  if r.eligible && !r.unmet.isEmpty && r.unmet.all (fun k => k == t) then 1 else 0

private theorem clears (t : Nat) (xs : List Nat) :
    (xs.filter (fun k => k != t)).isEmpty = xs.all (fun k => k == t) := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    by_cases h : x = t
    · simp [h, ih]
    · simp [h]

theorem row_delta (t : Nat) (r : Row) :
    ready (deliver t r) = ready r + credit t r := by
  rcases r with ⟨e, xs⟩
  simp only [ready, deliver, credit, clears]
  cases e <;> cases xs <;> simp

-- Addition avoids hiding an accidental loss of readiness behind Nat subtraction.
theorem exact_gain (t : Nat) (rows : List Row) :
    (rows.map (fun r => ready (deliver t r))).sum =
    (rows.map ready).sum + (rows.map (credit t)).sum := by
  induction rows with
  | nil => rfl
  | cons r rs ih =>
    simp only [List.map_cons, List.sum_cons]
    rw [ih, row_delta]
    ac_rfl

end Impact

#print axioms Impact.exact_gain
