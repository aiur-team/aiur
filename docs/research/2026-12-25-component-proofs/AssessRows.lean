-- BO-77 / V1-77-A. When may assess call one required case passed?
-- This is assess.ts after its input checks. Those reject a formal case without a checkRef, drop exact
-- repeats and return invalid_evidence for two different rows with one ID. The caller authenticates
-- captures, accepts only approved producers and establishes attempt order. Numbers stand for exact values.
namespace AssessRows

inductive Result where
  | pass | fail | other   -- other: skipped or unknown
  deriving DecidableEq

inductive Verdict where
  | passed | failed | unverified
  deriving DecidableEq

structure Scope where
  digest : Nat
  case : Nat              -- operation and environment
  kind : Nat
  checker : Nat           -- approved checkRef
  deriving DecidableEq

structure Row where
  id : Nat                -- observationId
  scope : Scope
  order : Option Nat
  producer : Nat
  attempt : Nat
  result : Result
  evidence : Nat          -- 0: blank
  deriving DecidableEq

def before (s r : Row) : Bool :=
  match s.order, r.order with
  | some a, some b => decide (a < b)
  | _, _ => false

-- The one row that comes after every other row.
def latest (rows : List Row) : Option Row :=
  rows.find? fun r => rows.all fun s => decide (s.id = r.id) || before s r

def judge (rows : List Row) : Verdict :=
  match latest rows with
  | none => .unverified
  | some r =>
    if rows.any fun s => decide (s.id ≠ r.id) && decide (s.attempt = r.attempt) &&
        decide (s.producer = r.producer) then .unverified
    else if r.evidence = 0 then .unverified
    else match r.result with
      | .fail => .failed
      | .other => .unverified
      | .pass => if rows.any fun s => decide (s.result = .fail) && decide (s.evidence = r.evidence)
          then .unverified else .passed

def assess (need : Scope) (all : List Row) : Verdict :=
  judge (all.filter fun r => decide (r.scope = need))

-- What the input checks leave behind: one ID never names two different rows.
def UniqueIds (rows : List Row) : Prop := ∀ r ∈ rows, ∀ s ∈ rows, s.id = r.id → s = r

-- Passed means: one row for exactly this scope passed, with evidence, after every other row.
theorem passed_is_exact_and_latest (need : Scope) (all : List Row)
    (unique : UniqueIds all) (h : assess need all = .passed) :
    ∃ r ∈ all, r.scope = need ∧ r.result = .pass ∧ r.evidence ≠ 0 ∧
      ∀ s ∈ all, s.scope = need → s = r ∨ before s r = true := by
  unfold assess judge at h
  split at h
  · cases h
  · rename_i r hr
    have mem := List.mem_of_find?_eq_some hr
    have top := List.find?_some hr
    simp only [List.mem_filter, decide_eq_true_eq] at mem
    simp only [List.all_eq_true, List.mem_filter, decide_eq_true_eq, Bool.or_eq_true] at top
    split at h
    · cases h
    · split at h
      · cases h
      · rename_i ev
        split at h
        · cases h
        · cases h
        · rename_i res
          exact ⟨r, mem.1, mem.2, res, ev, fun s ms hs => (top s ⟨ms, hs⟩).imp_left (unique r mem.1 s ms)⟩

-- After the input checks, evidence for another digest, case, kind or checker changes nothing.
theorem unrelated_ignored (need : Scope) (all extra : List Row)
    (h : ∀ r ∈ extra, r.scope ≠ need) : assess need (all ++ extra) = assess need all := by
  have none : extra.filter (fun r => decide (r.scope = need)) = [] := by
    rw [List.filter_eq_nil_iff]
    intro r m
    simp [h r m]
  unfold assess
  rw [List.filter_append, none, List.append_nil]

-- A single exact success is accepted, so the rule does not simply refuse everything.
theorem exact_success_passes (r : Row) (p : r.result = .pass) (e : r.evidence ≠ 0) :
    assess r.scope [r] = .passed := by
  simp [assess, judge, latest, p, e]

private def ok : Row := ⟨1, ⟨7, 1, 3, 5⟩, some 1, 1, 1, .pass, 9⟩
private def later : Row := { ok with id := 2, order := some 2, attempt := 2, evidence := 8 }
example : assess ok.scope [ok, { later with result := .other }] = .unverified := by decide
example : assess ok.scope [ok, { later with result := .fail }] = .failed := by decide
example : assess ok.scope [{ ok with result := .fail }, later] = .passed := by decide
example : assess ok.scope [ok, { later with order := none }] = .unverified := by decide
example : assess ok.scope [ok, { later with order := some 1 }] = .unverified := by decide
-- Without unique IDs the rule alone would accept a contradiction. assess.ts refuses it before this point.
example : assess ok.scope [ok, { ok with result := .fail, evidence := 8 }] = .passed := by decide

-- A second observation ID for any one (producer, attempt) now disputes the entire
-- case. Keep the earlier judge to reproduce the published December 25 comparison.
def disputed (need : Scope) (rows : List Row) : Bool :=
  rows.any fun r => decide (r.scope = need) && rows.any fun s =>
    decide (s.scope = need ∧ s.producer = r.producer ∧ s.attempt = r.attempt ∧ s.id ≠ r.id)

def current (need : Scope) (rows : List Row) : Verdict :=
  if disputed need rows then .unverified else assess need rows

theorem disputed_attempt_blocks (need : Scope) (rows : List Row) (r s : Row)
    (hr : r ∈ rows) (hs : s ∈ rows) (a : r.scope = need) (b : s.scope = need)
    (p : s.producer = r.producer) (t : s.attempt = r.attempt) (d : s.id ≠ r.id) :
    current need rows = .unverified := by
  have bad : disputed need rows = true := by
    simp only [disputed, List.any_eq_true, Bool.and_eq_true, decide_eq_true_eq]
    exact ⟨r, hr, a, s, hs, b, p, t, d⟩
  simp [current, bad]

-- This includes the old exact-and-latest guarantee, with the same assumptions.
theorem current_pass_requires_original (need : Scope) (rows : List Row)
    (h : current need rows = .passed) : assess need rows = .passed := by
  unfold current at h
  split at h
  · cases h
  · exact h

theorem current_exact_success (r : Row) (p : r.result = .pass) (e : r.evidence ≠ 0) :
    current r.scope [r] = .passed := by
  simp [current, disputed, exact_success_passes r p e]

private def repeatOld : Row := { ok with id := 3 }
example : assess ok.scope [ok, repeatOld, later] = .passed := by decide
example : current ok.scope [ok, repeatOld, later] = .unverified := by decide
example : current ok.scope [ok, repeatOld, { later with result := .fail }] = .unverified := by decide
example : current ok.scope [ok, { repeatOld with producer := 2 }, later] = .passed := by decide
example : current ok.scope [ok, { repeatOld with scope := { ok.scope with checker := 4 } }, later] = .passed := by decide

-- One digit per case for the comparison with assess.ts. Same nesting order as compare.mts.
private def digit : Verdict → String
  | .passed => "p" | .failed => "f" | .unverified => "u"
private def results := [Result.pass, .fail, .other]

private def rows (id : Nat) (scopes : List Scope) (orders : List (Option Nat))
    (producers evidence : List Nat) : List Row :=
  scopes.flatMap fun s => orders.flatMap fun o => producers.flatMap fun p =>
    [1, 2].flatMap fun a => results.flatMap fun r => evidence.map fun e => ⟨id, s, o, p, a, r, e⟩
private def wide (id : Nat) := rows id
  [⟨7, 1, 3, 5⟩, ⟨6, 1, 3, 5⟩, ⟨7, 2, 3, 5⟩, ⟨7, 1, 1, 5⟩, ⟨7, 1, 3, 4⟩]
  [none, some 0, some 1] [1, 2] [0, 8, 9]
private def narrow (id : Nat) := rows id [⟨7, 1, 3, 5⟩] [none, some 0, some 1, some 2] [1] [8, 9]

def table (check : Scope → List Row → Verdict) : IO Unit := do
  let out ← IO.getStdout
  let say (lists : List (List Row)) := out.putStrLn
    (lists.foldl (fun l rows => l ++ digit (check ⟨7, 1, 3, 5⟩ rows)) "")
  say [[]]
  for a in wide 1 do say ([a] :: (wide 2).map fun b => [a, b])
  for a in narrow 1 do say ((narrow 2).flatMap fun b => (narrow 3).map fun c => [a, b, c])

end AssessRows

def main (args : List String) : IO Unit :=
  match args with
  | [] => AssessRows.table AssessRows.assess
  | ["current"] => AssessRows.table AssessRows.current
  | _ => throw (IO.userError "Expected no arguments or current")

#print axioms AssessRows.passed_is_exact_and_latest
#print axioms AssessRows.unrelated_ignored
#print axioms AssessRows.exact_success_passes
#print axioms AssessRows.disputed_attempt_blocks
#print axioms AssessRows.current_pass_requires_original
#print axioms AssessRows.current_exact_success
