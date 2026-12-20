-- Research reference for lifting a whole ticket file on nightly evidence.
-- The caller fixes the same ordered membership and distinct nights up front.
namespace Lift

inductive Status where
  | green | failed | unknown
  deriving DecidableEq, Repr

open Status

def permitted (width required : Nat) (window : List (List Status)) : Bool :=
  required > 0 && width > 0 && window.length == required &&
    window.all (fun night => night.length == width && night.all (· == green))

-- Removing the whole file implies complete coverage and a green verdict for
-- every covered entry, regardless of which entry caused the review.
theorem every_member (width required : Nat) (window : List (List Status))
    (h : permitted width required window = true) :
    0 < required ∧ 0 < width ∧ window.length = required ∧
    ∀ night ∈ window, night.length = width ∧ ∀ s ∈ night, s = green := by
  simpa [permitted, and_assoc] using h

theorem blocks_sibling {width required : Nat} {window : List (List Status)}
    {night : List Status} (included : night ∈ window)
    {s : Status} (member : s ∈ night) (bad : s ≠ green) :
    permitted width required window = false := by
  cases h : permitted width required window with
  | false => rfl
  | true =>
    have all := (every_member _ _ _ h).2.2.2
    exact False.elim (bad ((all night included).2 s member))

example : permitted 2 3 (List.replicate 3 [green, green]) = true := by decide
example : permitted 2 3 (List.replicate 3 [green]) = false := by decide

-- One independent encoding of the five synthetic job summaries.
def nights : List (List Status) :=
  [[green, green], [failed, green], [green, failed], [failed, failed], [unknown, unknown]]
end Lift

def main : IO Unit := do
  for (a, i) in Lift.nights.zipIdx do
    for (b, j) in Lift.nights.zipIdx do
      for (c, k) in Lift.nights.zipIdx do
        IO.println s!"{i}{j}{k} {Lift.permitted 2 3 [a, b, c]}"
