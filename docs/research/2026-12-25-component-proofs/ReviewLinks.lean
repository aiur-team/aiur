-- BO-14 / V1-14-A. How evaluateReview chooses between human review and self-review.
-- Policy, PR, assigned ticket and approvals are trusted and fixed. Only links are editable.
namespace ReviewLinks

structure Rule where
  ticket : Nat
  pr : Option Nat      -- none: the rule holds on every PR
  required : Bool      -- false: self-review is enough ("off")

structure Link where
  repo : Nat
  ticket : Nat

structure Fixed where
  repo : Nat
  pr : Nat
  ticket : Option Nat  -- assignment verified by the caller, not PR text
  rules : List Rule
  default : Bool       -- true: the repository requires human review
  humanOnly : Bool
  outside : Bool       -- outside or unknown author
  approved : Bool      -- a qualifying human approved this head
  selfReview : Bool    -- worker self-review and handoff on this head

def linked (f : Fixed) (links : List Link) (t : Nat) : Bool :=
  links.any fun l => decide (l.repo = f.repo) && decide (l.ticket = t)

def demanded (f : Fixed) (links : List Link) : Bool :=
  f.rules.any fun r => r.required &&
    (linked f links r.ticket ||
      (decide (f.ticket = some r.ticket) && (decide (r.pr = none) || decide (r.pr = some f.pr))))

def exempt (f : Fixed) (_links : List Link) : Bool :=
  f.rules.any fun r => !r.required && decide (f.ticket = some r.ticket) && decide (r.pr = some f.pr)

-- true: an independent human must approve
def human (f : Fixed) (links : List Link) : Bool :=
  if f.outside then true else if f.humanOnly then true
  else if demanded f links then true else if exempt f links then false else f.default

def satisfied (f : Fixed) (links : List Link) : Bool :=
  if human f links then f.approved else f.selfReview

-- Adding links, in any order and number, never removes the need for a human.
theorem links_only_strengthen (f : Fixed) (links extra : List Link)
    (h : human f links = true) : human f (links ++ extra) = true := by
  have keep : demanded f links = true → demanded f (links ++ extra) = true := by
    intro d
    simp only [demanded, linked, List.any_eq_true, List.any_append, Bool.and_eq_true,
      Bool.or_eq_true] at d ⊢
    obtain ⟨r, m, q, c⟩ := d
    exact ⟨r, m, q, c.elim (fun l => Or.inl (Or.inl l)) Or.inr⟩
  unfold human at h ⊢
  have same : exempt f (links ++ extra) = exempt f links := rfl
  rw [same]
  cases ho : f.outside <;> cases hh : f.humanOnly <;> cases hd : demanded f links <;>
    cases hd' : demanded f (links ++ extra) <;> simp_all

-- Links to another repository change nothing.
theorem foreign_links_ignored (f : Fixed) (links extra : List Link)
    (h : ∀ l ∈ extra, l.repo ≠ f.repo) : human f (links ++ extra) = human f links := by
  have same : ∀ t, linked f (links ++ extra) t = linked f links t := by
    intro t
    have none : (extra.any fun l => decide (l.repo = f.repo) && decide (l.ticket = t)) = false := by
      rw [List.any_eq_false]
      intro l m
      simp [h l m]
    unfold linked
    rw [List.any_append, none, Bool.or_false]
  have d : demanded f (links ++ extra) = demanded f links := by
    unfold demanded
    simp only [same]
  unfold human
  rw [d]
  rfl

-- A repository that requires humans is relaxed only by a rule for this ticket and this PR.
theorem exception_is_scoped (f : Fixed) (links : List Link)
    (d : f.default = true) (h : human f links = false) :
    ∃ r ∈ f.rules, r.required = false ∧ f.ticket = some r.ticket ∧ r.pr = some f.pr := by
  have e : exempt f links = true := by
    unfold human at h
    cases f.outside <;> cases f.humanOnly <;> cases demanded f links <;>
      cases he : exempt f links <;> simp_all
  simp only [exempt, List.any_eq_true, Bool.and_eq_true, Bool.not_eq_true',
    decide_eq_true_eq] at e
  obtain ⟨r, m, ⟨q, t⟩, p⟩ := e
  exact ⟨r, m, q, t, p⟩

-- If a human was needed and had not approved, no link can make the PR satisfied.
theorem missing_approval_stays (f : Fixed) (links extra : List Link)
    (h : human f links = true) (n : satisfied f links = false) :
    satisfied f (links ++ extra) = false := by
  unfold satisfied at n ⊢
  rw [links_only_strengthen f links extra h]
  simpa [h] using n

-- A link can finish a PR that lacked self-review only when a human already approved it.
theorem link_swaps_proof_only_for_approval (f : Fixed) (links extra : List Link)
    (n : satisfied f links = false) (y : satisfied f (links ++ extra) = true) :
    f.approved = true := by
  unfold satisfied at n y
  cases h : human f links with
  | true =>
    rw [links_only_strengthen f links extra h] at y
    simpa using y
  | false =>
    rw [h] at n
    cases h' : human f (links ++ extra) with
    | true => rw [h'] at y; simpa using y
    | false => rw [h'] at y; simp at n y; rw [n] at y; cases y

-- Ticket 42 may use self-review on PR 17 only. Ticket 41 requires a human.
private def pr17 : Fixed :=
  { repo := 1, pr := 17, ticket := some 42, default := true, humanOnly := false, outside := false,
    approved := false, selfReview := true, rules := [⟨42, some 17, false⟩, ⟨41, none, true⟩] }
example : human pr17 [] = false := by decide
example : human { pr17 with pr := 18 } [] = true := by decide
example : human pr17 [⟨1, 41⟩] = true := by decide
example : human pr17 [⟨2, 41⟩] = false := by decide
example : human { pr17 with ticket := none } [⟨1, 42⟩] = true := by decide
-- The swap above really happens: no self-review, one approval, then one added link.
example : satisfied { pr17 with selfReview := false, approved := true } [] = false ∧
    satisfied { pr17 with selfReview := false, approved := true } [⟨1, 41⟩] = true := by decide

-- One line per case for the comparison with policy.ts. Same nesting order as compare.mts.
private def upTo2 (xs : List α) : List (List α) :=
  [[]] ++ xs.map (fun a => [a]) ++ xs.flatMap fun a => xs.map fun b => [a, b]
private def bools := [false, true]
private def bit (b : Bool) := if b then "1" else "0"

def table : IO Unit := do
  let rules := upTo2 ([41, 42].flatMap fun t => [none, some 17, some 18].flatMap fun p =>
    bools.map fun q => (⟨t, p, q⟩ : Rule))
  let links := upTo2 ([1, 2].flatMap fun r => [41, 42].map fun t => (⟨r, t⟩ : Link))
  let out ← IO.getStdout
  for rs in rules do
    let mut line := ""
    for ls in links do for pr in [17, 18] do for t in [none, some 41, some 42] do
      for d in bools do for ho in bools do for o in bools do
        let f : Fixed := ⟨1, pr, t, rs, d, ho, o, false, false⟩
        line := line ++ bit (human f ls)
        for a in bools do for s in bools do
          line := line ++ bit (satisfied { f with approved := a, selfReview := s } ls)
    out.putStrLn line

end ReviewLinks

def main : IO Unit := ReviewLinks.table

#print axioms ReviewLinks.links_only_strengthen
#print axioms ReviewLinks.foreign_links_ignored
#print axioms ReviewLinks.exception_is_scoped
#print axioms ReviewLinks.missing_approval_stays
#print axioms ReviewLinks.link_swaps_proof_only_for_approval
