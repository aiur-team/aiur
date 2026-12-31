/- Per-ticket closure. The host has already excluded superseded and withdrawn rows,
authenticated the observations and bound each one to its own agreement. Unsettled rows
are present with an unknown status. No external effect or time source is modeled. -/
import Std

namespace Promises

inductive Result where
  | yes | no | unknown
  deriving DecidableEq, Repr

structure Reading where
  target : Nat
  revision : Nat
  build : Nat
  changes : Nat
  audience : Nat
  enabled : Bool
  deriving DecidableEq, Repr

structure Claim where
  raw : Result
  view : Option Reading
  deriving DecidableEq, Repr

/-- Compare two complete live observations identified by the host. Other kinds of
    delivery and missing live facts carry no shared deployment assertion here. -/
def conflict (target : Nat) (a b : Claim) : Bool :=
  match a.view, b.view with
  | some u, some v =>
    u.target == target && v.target == target &&
      (u.revision != v.revision || u.build != v.build || u.changes != v.changes ||
        (u.audience == v.audience && u.enabled != v.enabled))
  | _, _ => false

def disputed (rows : List Claim) (item : Claim) : Bool :=
  match item.view with
  | none => false
  | some v => rows.any fun a => rows.any fun b => conflict v.target a b

def decision (rows : List Claim) (item : Claim) : Result :=
  if disputed rows item then .unknown else item.raw

def evaluate (complete : Bool) (rows : List Claim) : Result :=
  if !complete || rows.isEmpty then .unknown
  else if rows.any (fun x => decide (decision rows x = .no)) then .no
  else if rows.all (fun x => decide (decision rows x = .yes)) then .yes
  else .unknown

theorem conflict_exact (target : Nat) (a b : Reading) (x y : Result) :
    conflict target ⟨x, some a⟩ ⟨y, some b⟩ = true ↔
      a.target = target ∧ b.target = target ∧
        (a.revision ≠ b.revision ∨ a.build ≠ b.build ∨ a.changes ≠ b.changes ∨
         (a.audience = b.audience ∧ a.enabled ≠ b.enabled)) := by
  simp [conflict, or_assoc, and_assoc]

theorem disputed_exact (xs : List Claim) (x : Claim) (v : Reading) (hx : x.view = some v) :
    disputed xs x = true ↔ ∃ a ∈ xs, ∃ b ∈ xs, conflict v.target a b = true := by
  simp only [disputed, hx, List.any_eq_true]

theorem item_exact (xs : List Claim) (x : Claim) :
    decision xs x = .yes ↔ x.raw = .yes ∧ disputed xs x = false := by
  cases h : disputed xs x <;> simp [decision, h]

theorem accepts_exact (complete : Bool) (xs : List Claim) :
    evaluate complete xs = .yes ↔ complete = true ∧ xs ≠ [] ∧
      ∀ x ∈ xs, x.raw = .yes ∧ disputed xs x = false := by
  constructor
  · intro h
    unfold evaluate at h
    split at h
    · contradiction
    next notEmpty =>
      split at h
      · contradiction
      split at h
      next all =>
        simp at notEmpty
        exact ⟨notEmpty.1, notEmpty.2, fun x hx =>
          (item_exact xs x).mp (of_decide_eq_true ((List.all_eq_true.mp all) x hx))⟩
      · contradiction
  · rintro ⟨rfl, ne, every⟩
    have each : ∀ x ∈ xs, decision xs x = .yes :=
      fun x hx => (item_exact xs x).mpr (every x hx)
    have noBad : xs.any (fun x => decide (decision xs x = .no)) = false := by
      apply Bool.eq_false_iff.mpr
      intro anyBad
      obtain ⟨x, hx, fail⟩ := List.any_eq_true.mp anyBad
      simp [each x hx] at fail
    have all : xs.all (fun x => decide (decision xs x = .yes)) = true :=
      List.all_eq_true.mpr fun x hx => decide_eq_true (each x hx)
    simp [evaluate, ne, noBad, all]

theorem negative_exact (complete : Bool) (xs : List Claim) :
    evaluate complete xs = .no ↔ complete = true ∧ ∃ x ∈ xs, decision xs x = .no := by
  cases complete
  · simp [evaluate]
  cases xs with
  | nil => simp [evaluate]
  | cons x xs =>
    unfold evaluate
    simp only [Bool.not_true, List.isEmpty_cons, Bool.false_or, Bool.false_eq_true, ite_false]
    split
    next h =>
      obtain ⟨v, hv, no⟩ := List.any_eq_true.mp h
      exact iff_of_true rfl ⟨trivial, v, hv, of_decide_eq_true no⟩
    next h =>
      simp only [List.any_eq_true, decide_eq_true_eq] at h
      have neither : ¬ (True ∧ ∃ r ∈ x :: xs, decision (x :: xs) r = .no) :=
        fun pair => h pair.2
      split <;> exact iff_of_false (by decide) neither

theorem missing_blocks (xs : List Claim) (x : Claim) (present : x ∈ xs) (missing : x.raw = .unknown) :
    evaluate true xs ≠ .yes := by
  intro ok
  have known := ((accepts_exact true xs).mp ok).2.2 x present
  simp [missing] at known

theorem disagreement_blocks (xs : List Claim) (x a b : Claim) (v : Reading)
    (hx : x ∈ xs) (ha : a ∈ xs) (hb : b ∈ xs) (atTarget : x.view = some v)
    (disagree : conflict v.target a b = true) : evaluate true xs ≠ .yes := by
  intro ok
  have held := (disputed_exact xs x v atTarget).mpr ⟨a, ha, b, hb, disagree⟩
  have consistent := (((accepts_exact true xs).mp ok).2.2 x hx).2
  simp [consistent] at held

theorem same_members (xs ys : List Claim) (same : ∀ x, x ∈ xs ↔ x ∈ ys) (complete : Bool) :
    evaluate complete xs = evaluate complete ys := by
  have sameEmpty : xs.isEmpty = ys.isEmpty := by
    cases xs with
    | nil =>
      cases ys with
      | nil => rfl
      | cons y tail => have bad := same y; simp at bad
    | cons x tail =>
      cases ys with
      | nil => have bad := same x; simp at bad
      | cons _ _ => rfl
  have equal : ∀ x, disputed xs x = disputed ys x := by
    intro x
    apply Bool.eq_iff_iff.mpr
    cases view : x.view <;> simp only [disputed, view, List.any_eq_true, same]
  have effective : ∀ x, decision xs x = decision ys x := by
    intro x
    simp only [decision, equal]
  have someNo : xs.any (fun x => decide (decision xs x = .no)) =
                ys.any (fun x => decide (decision ys x = .no)) := by
    apply Bool.eq_iff_iff.mpr
    simp only [List.any_eq_true, same, effective]
  have allYes : xs.all (fun x => decide (decision xs x = .yes)) =
                ys.all (fun x => decide (decision ys x = .yes)) := by
    apply Bool.eq_iff_iff.mpr
    simp only [List.all_eq_true, same, effective]
  simp only [evaluate, sameEmpty, someNo, allYes]

theorem reorder (xs ys : List Claim) (same : xs.Perm ys) (complete : Bool) :
    evaluate complete xs = evaluate complete ys :=
  same_members xs ys (fun _ => same.mem_iff) complete

theorem repeat_summary (xs : List Claim) (x : Claim) (complete : Bool) :
    evaluate complete (x :: x :: xs) = evaluate complete (x :: xs) :=
  same_members _ _ (by simp) complete

theorem all_removed (complete : Bool) : evaluate complete [] = .unknown := by
  cases complete <;> rfl

theorem list_incomplete (xs : List Claim) : evaluate false xs = .unknown := by
  simp [evaluate]

/-- The original live receipt and agreement have already been matched. Each read below
    uses a well-formed snapshot for the same target. The retired case covers a
    separately verified withdrawal or replacement of this exact outcome. -/
inductive Update where
  | running | failed | disabled | missing | retired
  deriving DecidableEq, Repr

inductive After where
  | holds | regressed | unknown | ended
  deriving DecidableEq, Repr

def recheck (oldRev oldTime rev time : Nat) (item : Update) : After :=
  if item = .retired then .ended
  else if time < oldTime ∨ rev < oldRev then .unknown
  else match item with
    | .running => .holds
    | .failed => if rev > oldRev ∨ time > oldTime then .regressed else .unknown
    | .disabled => if rev > oldRev then .regressed else .unknown
    | _ => .unknown

theorem failed_exact (r t v n : Nat) :
    recheck r t v n .failed = .regressed ↔ v ≥ r ∧ n ≥ t ∧ (v > r ∨ n > t) := by
  unfold recheck
  split
  · contradiction
  split
  · simp; omega
  · simp; omega

theorem disabled_exact (r t v n : Nat) :
    recheck r t v n .disabled = .regressed ↔ v > r ∧ n ≥ t := by
  unfold recheck
  split
  · contradiction
  split
  · simp; omega
  · simp; omega

theorem only_current (r t v n : Nat) (reading : Update)
    (failure : recheck r t v n reading = .regressed) : v ≥ r ∧ n ≥ t := by
  apply Classical.byContradiction
  intro bad
  have old : n < t ∨ v < r := by omega
  unfold recheck at failure
  split at failure
  · contradiction
  · contradiction

theorem missing_stays_unknown (r t v n : Nat) :
    recheck r t v n .missing = .unknown := by
  simp [recheck]

theorem retired_ends (r t v n : Nat) : recheck r t v n .retired = .ended := by
  simp [recheck]

end Promises
