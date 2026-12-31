/- Ordinary offline review decisions. The caller authenticates identities, stops, observations,
   answers and their scope. No statement about provider behavior or storage atomicity. -/
namespace Review

/-- One earlier round. Inconsistent evidence overrides any answer in that round.
    A current dispute may coexist with other missing answers. -/
inductive Evidence
  | settled | missing | disputed | uncertain
  deriving DecidableEq, Repr

inductive Result
  | held | human | ready
  deriving DecidableEq, Repr

structure Read where
  valid : Bool
  notice : Bool
  newHead : Bool
  changed : Bool

open Evidence Result

/-- Accumulate the strictest requirement independently of the order of rounds.
    History validation is a precondition. This operation never reorders a history. -/
def join : Evidence → Evidence → Evidence
  | uncertain, _ | _, uncertain => uncertain
  | disputed, _  | _, disputed  => disputed
  | missing, _   | _, missing   => missing
  | settled, settled => settled

def fold : List Evidence → Evidence
  | [] => settled
  | e :: es => join e (fold es)

def verdict (r : Read) (xs : List Evidence) : Result :=
  if !r.valid then held else
    match fold xs with
    | uncertain | missing => held
    | disputed => human
    | settled => if r.notice && r.newHead && r.changed then ready else held

theorem clean (xs : List Evidence) :
    fold xs = settled ↔ ∀ e ∈ xs, e = settled := by
  induction xs with
  | nil => simp [fold]
  | cons x xs ih =>
    simp only [fold, List.forall_mem_cons, ← ih]
    cases x <;> cases fold xs <;> simp [join]

theorem unknown (xs : List Evidence) :
    fold xs = uncertain ↔ uncertain ∈ xs := by
  induction xs with
  | nil => simp [fold]
  | cons x xs ih =>
    simp only [fold, List.mem_cons, ← ih]
    cases x <;> cases fold xs <;> simp [join]

theorem contested (xs : List Evidence) :
    fold xs = disputed ↔ uncertain ∉ xs ∧ disputed ∈ xs := by
  induction xs with
  | nil => simp [fold]
  | cons x xs ih =>
    have hu := unknown xs
    simp only [fold, List.mem_cons, ← hu]
    cases x <;> cases e : fold xs <;> simp [e, join] at ih hu ⊢ <;> grind

theorem ready_exact (r : Read) (xs : List Evidence) :
    verdict r xs = ready ↔ r.valid ∧ r.notice ∧ r.newHead ∧ r.changed ∧
      ∀ e ∈ xs, e = settled := by
  rw [← clean]
  cases r with
  | mk v n h c =>
    cases v <;> cases e : fold xs <;> simp [verdict, e] <;> grind

theorem human_exact (r : Read) (xs : List Evidence) :
    verdict r xs = human ↔ r.valid ∧ uncertain ∉ xs ∧ disputed ∈ xs := by
  rw [← contested]
  cases r with
  | mk v n h c =>
    cases v <;> cases e : fold xs <;> simp [verdict, e] <;> grind

theorem hold_uncertain (r : Read) (xs : List Evidence) (hu : uncertain ∈ xs) :
    verdict r xs = held := by
  simp [verdict, (unknown xs).mpr hu]

theorem hold_missing (r : Read) (xs : List Evidence)
    (hm : missing ∈ xs) (hn : disputed ∉ xs) : verdict r xs = held := by
  cases eq : verdict r xs with
  | held => rfl
  | ready => exact absurd (((ready_exact r xs).mp eq).2.2.2.2 missing hm) (by decide)
  | human => exact absurd (((human_exact r xs).mp eq).2.2) hn

theorem duplicate (r : Read) (x : Evidence) (xs : List Evidence) :
    verdict r (x :: x :: xs) = verdict r (x :: xs) := by
  simp only [verdict, fold]
  cases x <;> cases fold xs <;> rfl

theorem swap (r : Read) (x y : Evidence) (xs : List Evidence) :
    verdict r (x :: y :: xs) = verdict r (y :: x :: xs) := by
  simp only [verdict, fold]
  cases x <;> cases y <;> cases fold xs <;> rfl

end Review
