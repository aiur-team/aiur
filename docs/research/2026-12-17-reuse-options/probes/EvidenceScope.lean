-- BO-77 research model. Only trusted, successful, current and unambiguous
-- observations reach this projection. Verification of those inputs is separate.
namespace EvidenceScope

inductive Kind where
  | fixture | live | model | bounded | theoremProof
  deriving DecidableEq

-- Each Nat denotes a lossless immutable identity, never an agent-provided status.
structure Need where
  subject : Nat    -- revision and subject linked to the candidate artifact
  task : Nat       -- operation and environment
  kind : Kind
  plan : Nat       -- approved statement, harness, checker, settings and domain
  producer : Nat   -- authorized job or native checker identity
  deriving DecidableEq

def matchOne (need got : Need) : Bool :=
  decide (got.subject = need.subject) && decide (got.task = need.task) &&
  decide (got.kind = need.kind) && decide (got.plan = need.plan) &&
  decide (got.producer = need.producer)

def covered (need : Need) (successes : List Need) : Bool :=
  successes.any (matchOne need)

-- Compare a field-by-field test with membership of the complete requirement.
theorem exact (need : Need) (successes : List Need) :
    covered need successes = true ↔ need ∈ successes := by
  have one (got : Need) : matchOne need got = true ↔ need = got := by
    rw [eq_comm (a := need) (b := got)]
    cases need
    cases got
    simp [matchOne, and_assoc]
  induction successes with
  | nil => simp [covered]
  | cons head tail ih =>
    unfold covered at *
    simp only [List.any_cons, Bool.or_eq_true, one, ih, List.mem_cons]

theorem unrelated (need : Need) (xs extra : List Need) (h : need ∉ extra) :
    covered need (xs ++ extra) = covered need xs := by
  apply Bool.eq_iff_iff.mpr
  simp [exact, h]

theorem accepts (need : Need) (xs : List Need) :
    covered need (need :: xs) = true := (exact _ _).mpr (by simp)

private def original : Need := ⟨17, 1, .model, 5, 7⟩
example : covered original [{original with plan := 4}] = false := by decide
example : covered {original with kind := .live} [original] = false := by decide
example : covered original [{original with subject := 16}] = false := by decide

end EvidenceScope

#print axioms EvidenceScope.exact
#print axioms EvidenceScope.unrelated
#print axioms EvidenceScope.accepts
