-- P4. When the same observation is delivered again, does it count once, and does a conflict survive any order?
-- Extends ../2026-12-25-component-proofs/AssessRows.lean, which starts after validation and deduplication.
import AssessRows
namespace AssessRows

-- The imported rows and digits are private there.
private def ok : Row := ⟨1, ⟨7, 1, 3, 5⟩, some 1, 1, 1, .pass, 9⟩
private def digit : Verdict → String
  | .passed => "p" | .failed => "f" | .unverified => "u"

-- What happens before `current`: assess.ts reads deliveries one at a time, refuses a malformed row,
-- skips an exact repeat of an observation ID and refuses a different row under a known ID.
-- 0 stands for a blank ID, producer or attempt. `none` is `invalid_evidence`. A repeat is an equal `Row`.
-- `Row` merges skipped with unknown and all blank evidence, where assess.ts sees different rows and refuses the batch.
def wellFormed (r : Row) : Bool := decide (r.id ≠ 0) && decide (r.producer ≠ 0) && decide (r.attempt ≠ 0)

def scan : List Row → List Row → Option (List Row)
  | [], seen => some seen
  | r :: rest, seen =>
    if wellFormed r then
      match seen.find? fun p => decide (p.id = r.id) with
      | some p => if p = r then scan rest seen else none
      | none => scan rest (seen ++ [r])
    else none

def deliver (need : Scope) (rows : List Row) : Option Verdict := (scan rows []).map (current need)
-- The report's `history` when `need` is the only required case.
def history (need : Scope) (rows : List Row) : Option (List Row) :=
  (scan rows []).map fun kept => kept.filter fun r => decide (r.scope = need)

def Same (a b : List Row) : Prop := ∀ r, r ∈ a ↔ r ∈ b

theorem scan_some (rows : List Row) : ∀ seen kept, UniqueIds seen → seen.Nodup → scan rows seen = some kept →
    kept.Nodup ∧ UniqueIds kept ∧ (∀ r ∈ rows, wellFormed r = true) ∧ ∀ r, r ∈ kept ↔ r ∈ seen ∨ r ∈ rows := by
  induction rows with
  | nil => intro seen kept u n h; simp only [scan, Option.some.injEq] at h; subst h; simp [u, n]
  | cons r rest ih =>
    intro seen kept u n h
    unfold scan at h
    split at h
    · rename_i good
      split at h
      · rename_i p hp
        split at h
        · rename_i e
          subst e
          have m := List.mem_of_find?_eq_some hp
          obtain ⟨a, b, c, d⟩ := ih seen kept u n h
          refine ⟨a, b, ?_, ?_⟩
          · intro x hx
            rcases List.mem_cons.mp hx with e | hx
            · exact e ▸ good
            · exact c x hx
          · intro x
            rw [d x, List.mem_cons]
            constructor
            · rintro (h | h) <;> simp [h]
            · rintro (h | h | h)
              · exact .inl h
              · exact .inl (h ▸ m)
              · exact .inr h
        · cases h
      · rename_i hp
        have fresh : ∀ p ∈ seen, p.id ≠ r.id := by simpa using hp
        have u' : UniqueIds (seen ++ [r]) := by
          intro x hx y hy e
          simp only [List.mem_append, List.mem_singleton] at hx hy
          rcases hx with hx | hx <;> rcases hy with hy | hy
          · exact u x hx y hy e
          · subst hy; exact absurd e.symm (fresh x hx)
          · subst hx; exact absurd e (fresh y hy)
          · rw [hx, hy]
        have n' : (seen ++ [r]).Nodup := by
          rw [List.nodup_append]
          refine ⟨n, by simp, ?_⟩
          intro x hx y hy e
          simp only [List.mem_singleton] at hy
          exact fresh x hx (by rw [e, hy])
        obtain ⟨a, b, c, d⟩ := ih _ kept u' n' h
        refine ⟨a, b, ?_, ?_⟩
        · intro x hx
          rcases List.mem_cons.mp hx with e | hx
          · exact e ▸ good
          · exact c x hx
        · intro x; rw [d x]; simp [or_assoc]
    · cases h

theorem scan_accepts (rows : List Row) : ∀ seen, (∀ r ∈ rows, wellFormed r = true) →
    (∀ r, r ∈ seen ∨ r ∈ rows → ∀ s, s ∈ seen ∨ s ∈ rows → s.id = r.id → s = r) →
    ∃ kept, scan rows seen = some kept := by
  induction rows with
  | nil => intro seen _ _; exact ⟨seen, rfl⟩
  | cons r rest ih =>
    intro seen good u
    unfold scan
    rw [ite_eq_left (good r (by simp))]
    have good' : ∀ x ∈ rest, wellFormed x = true := fun x hx => good x (by simp [hx])
    split
    · rename_i p hp
      have m := List.mem_of_find?_eq_some hp
      have e : p.id = r.id := by simpa using List.find?_some hp
      rw [ite_eq_left (u r (by simp) p (.inl m) e)]
      exact ih seen good' fun x hx y hy => u x (hx.imp_right (by simp +contextual)) y (hy.imp_right (by simp +contextual))
    · refine ih _ good' fun x hx y hy => u x ?_ y ?_
      · simpa [or_assoc] using hx
      · simpa [or_assoc] using hy

-- A batch is accepted exactly when every row is well formed and no ID names two different rows.
theorem accepted_iff (rows : List Row) :
    (∃ kept, scan rows [] = some kept) ↔ (∀ r ∈ rows, wellFormed r = true) ∧ UniqueIds rows := by
  constructor
  · rintro ⟨kept, h⟩
    obtain ⟨_, u, g, d⟩ := scan_some rows [] kept (by simp [UniqueIds]) (by simp) h
    refine ⟨g, fun r hr s hs => u r ((d r).2 (.inr hr)) s ((d s).2 (.inr hs))⟩
  · rintro ⟨g, u⟩
    exact scan_accepts rows [] g fun r hr s hs => u r (by simpa using hr) s (by simpa using hs)

theorem latest_same (a b : List Row) (u : UniqueIds a) (h : Same a b) : latest a = latest b := by
  have key : ∀ (x y : List Row), UniqueIds x → Same x y → ∀ r, latest x = some r → latest y = some r := by
    intro x y u h r hr
    have mr := List.mem_of_find?_eq_some hr
    have top := List.find?_some hr
    simp only [List.all_eq_true, Bool.or_eq_true, decide_eq_true_eq] at top
    cases hy : latest y with
    | none =>
      exfalso
      have := List.find?_eq_none.mp hy r ((h r).1 mr)
      apply this
      simp only [List.all_eq_true, Bool.or_eq_true, decide_eq_true_eq]
      exact fun s hs => top s ((h s).2 hs)
    | some q =>
      have mq := (h q).2 (List.mem_of_find?_eq_some hy)
      have topq := List.find?_some hy
      simp only [List.all_eq_true, Bool.or_eq_true, decide_eq_true_eq] at topq
      rcases top q mq with e | e
      · rw [u r mr q mq e]
      · rcases topq r ((h r).1 mr) with e' | e'
        · rw [u r mr q mq e'.symm]
        · exfalso
          unfold before at e e'
          split at e <;> split at e' <;> simp_all <;> omega
  cases ha : latest a with
  | some r => exact (key a b u h r ha).symm
  | none =>
    cases hb : latest b with
    | none => rfl
    | some r =>
      have ub : UniqueIds b := fun r hr s hs => u r ((h r).2 hr) s ((h s).2 hs)
      have := key b a ub (fun r => (h r).symm) r hb
      rw [ha] at this; cases this

theorem any_same (a b : List Row) (h : Same a b) (p : Row → Bool) : a.any p = b.any p := by
  rw [Bool.eq_iff_iff]
  simp only [List.any_eq_true]
  exact ⟨fun ⟨x, m, q⟩ => ⟨x, (h x).1 m, q⟩, fun ⟨x, m, q⟩ => ⟨x, (h x).2 m, q⟩⟩

theorem current_same (need : Scope) (a b : List Row) (u : UniqueIds a) (h : Same a b) :
    current need a = current need b := by
  have hd : disputed need a = disputed need b := by
    unfold disputed
    rw [any_same a b h]
    congr 1; funext r
    rw [any_same a b h]
  have hf : Same (a.filter fun r => decide (r.scope = need)) (b.filter fun r => decide (r.scope = need)) := by
    intro r; simp only [List.mem_filter, h r]
  have uf : UniqueIds (a.filter fun r => decide (r.scope = need)) :=
    fun r hr s hs => u r (List.mem_filter.mp hr).1 s (List.mem_filter.mp hs).1
  unfold current assess judge
  rw [hd, latest_same _ _ uf hf]
  simp only [any_same _ _ hf]

-- MAIN. Within one call, the verdict depends only on WHICH observations were delivered: not on their order,
-- and not on how many times or where any of them was delivered again. `history` keeps the order of arrival.
theorem delivery_is_a_set (need : Scope) (a b : List Row) (h : Same a b) : deliver need a = deliver need b := by
  unfold deliver
  cases ha : scan a [] with
  | none =>
    cases hb : scan b [] with
    | none => rfl
    | some kb =>
      have := (accepted_iff b).1 ⟨kb, hb⟩
      obtain ⟨k, hk⟩ := (accepted_iff a).2 ⟨fun r hr => this.1 r ((h r).1 hr),
        fun r hr s hs => this.2 r ((h r).1 hr) s ((h s).1 hs)⟩
      rw [ha] at hk; cases hk
  | some ka =>
    have g := (accepted_iff a).1 ⟨ka, ha⟩
    obtain ⟨kb, hb⟩ := (accepted_iff b).2 ⟨fun r hr => g.1 r ((h r).2 hr),
      fun r hr s hs => g.2 r ((h r).2 hr) s ((h s).2 hs)⟩
    rw [hb]
    obtain ⟨_, ua, _, da⟩ := scan_some a [] ka (by simp [UniqueIds]) (by simp) ha
    obtain ⟨_, _, _, db⟩ := scan_some b [] kb (by simp [UniqueIds]) (by simp) hb
    simp only [Option.map_some, Option.some.injEq]
    exact current_same need ka kb ua fun r => by rw [da r, db r]; simp [h r]

theorem redelivery_counts_once (need : Scope) (before after : List Row) (r : Row)
    (h : r ∈ before ++ after) : deliver need (before ++ r :: after) = deliver need (before ++ after) := by
  apply delivery_is_a_set
  intro x
  simp only [List.mem_append, List.mem_cons] at h ⊢
  constructor
  · rintro (m | rfl | m)
    · exact .inl m
    · exact h
    · exact .inr m
  · rintro (m | m) <;> simp [m]

theorem arrival_order_is_irrelevant (need : Scope) (a b : List Row) (h : a.Perm b) :
    deliver need a = deliver need b := delivery_is_a_set need a b fun _ => h.mem_iff

-- Every delivered observation of the case is in history, once, and nothing else is.
theorem history_keeps_each_once (need : Scope) (rows kept : List Row) (h : history need rows = some kept) :
    kept.Nodup ∧ ∀ r, r ∈ kept ↔ r ∈ rows ∧ r.scope = need := by
  unfold history at h
  cases hs : scan rows [] with
  | none => simp [hs] at h
  | some all =>
    obtain ⟨n, _, _, d⟩ := scan_some rows [] all (by simp [UniqueIds]) (by simp) hs
    simp only [hs, Option.map_some, Option.some.injEq] at h
    subst h
    exact ⟨n.filter _, fun r => by simp [d r]⟩

-- Two contents under one ID refuse the batch, wherever they arrive and whatever they are about.
theorem changed_copy_refuses (need : Scope) (rows : List Row) (r s : Row) (hr : r ∈ rows) (hs : s ∈ rows)
    (e : s.id = r.id) (d : s ≠ r) : deliver need rows = none := by
  unfold deliver
  cases h : scan rows [] with
  | none => rfl
  | some kept => exact absurd (((accepted_iff rows).1 ⟨kept, h⟩).2 r hr s hs e) d

-- Within the required case, two IDs for one producer and attempt never yield passed or failed.
theorem disputed_delivery_blocks (need : Scope) (rows : List Row) (r s : Row) (hr : r ∈ rows) (hs : s ∈ rows)
    (a : r.scope = need) (b : s.scope = need) (p : s.producer = r.producer) (t : s.attempt = r.attempt)
    (d : s.id ≠ r.id) : deliver need rows = none ∨ deliver need rows = some .unverified := by
  unfold deliver
  cases h : scan rows [] with
  | none => exact .inl rfl
  | some kept =>
    obtain ⟨_, _, _, m⟩ := scan_some rows [] kept (by simp [UniqueIds]) (by simp) h
    right
    simp only [Option.map_some, Option.some.injEq]
    exact disputed_attempt_blocks need kept r s ((m r).2 (.inr hr)) ((m s).2 (.inr hs)) a b p t d

-- A failure can stand beside `passed` only if a different attempt with its own evidence is confirmed later.
-- The failure is then still in `history`.
theorem pass_over_failure_is_a_later_run (need : Scope) (rows : List Row) (s : Row) (hs : s ∈ rows)
    (b : s.scope = need) (f : s.result = .fail) (h : deliver need rows = some .passed) :
    (∃ r ∈ rows, r.scope = need ∧ r.result = .pass ∧ before s r = true ∧ r.evidence ≠ s.evidence ∧
      (r.producer, r.attempt) ≠ (s.producer, s.attempt)) ∧ ∃ kept, history need rows = some kept ∧ s ∈ kept := by
  unfold deliver at h
  cases hk : scan rows [] with
  | none => simp [hk] at h
  | some kept =>
    obtain ⟨_, u, _, m⟩ := scan_some rows [] kept (by simp [UniqueIds]) (by simp) hk
    simp only [hk, Option.map_some, Option.some.injEq] at h
    have ms := (m s).2 (.inr hs)
    refine ⟨?_, kept.filter (fun r => decide (r.scope = need)), by simp [history, hk], by simp [ms, b]⟩
    have old := current_pass_requires_original need kept h
    obtain ⟨r, mr, sr, pr, _, top⟩ := passed_is_exact_and_latest need kept u old
    have ne : s ≠ r := by rintro rfl; rw [f] at pr; cases pr
    have bf := (top s ms b).resolve_left ne
    refine ⟨r, by simpa using (m r).1 mr, sr, pr, bf, ?_, ?_⟩
    · intro ev
      unfold assess judge at old
      split at old
      · cases old
      · rename_i q hq
        have mq := List.mem_of_find?_eq_some hq
        have tq := List.find?_some hq
        simp only [List.mem_filter, decide_eq_true_eq] at mq
        simp only [List.all_eq_true, List.mem_filter, Bool.or_eq_true, decide_eq_true_eq] at tq
        have qr : q = r := by
          rcases top q mq.1 mq.2 with e | e
          · exact e
          · rcases tq r ⟨mr, sr⟩ with e' | e'
            · exact (u q mq.1 r mr e').symm
            · exfalso; unfold before at e e'; split at e <;> split at e' <;> simp_all <;> omega
        subst qr
        have hit : ((kept.filter fun r => decide (r.scope = need)).any fun s =>
            decide (s.result = .fail) && decide (s.evidence = q.evidence)) = true := by
          simp only [List.any_eq_true, List.mem_filter, Bool.and_eq_true, decide_eq_true_eq]
          exact ⟨s, ⟨ms, b⟩, f, ev.symm⟩
        rw [pr] at old
        simp [hit] at old
    · intro e
      simp only [Prod.mk.injEq] at e
      have d : s.id ≠ r.id := fun i => ne (u r mr s ms i)
      have := disputed_attempt_blocks need kept r s mr ms sr b e.1.symm e.2.symm d
      rw [this] at h; cases h

-- The hypotheses are reachable and the rule is not a constant. Two IDs for one attempt are in AssessRows.lean and the deck below.
private def red : Row := { ok with id := 4, result := .fail, attempt := 3, evidence := 7, order := some 0 }
example : deliver ok.scope [red, ok, red] = some .passed := by decide
example : deliver ok.scope [ok, red, ok] = some .passed := by decide
example : history ok.scope [red, ok, red] = some [red, ok] := by decide
example : deliver ok.scope [ok, { red with order := some 5 }, ok] = some .failed := by decide
example : deliver ok.scope [ok, { red with order := some 1 }] = some .unverified := by decide
example : deliver ok.scope [ok, red, { ok with result := .fail }] = none := by decide

-- Every sequence of up to four deliveries from each deck. One line each: verdict, then history as row numbers.
-- The first deck reuses IDs, blanks identities and changes scope. In the second each ID names one row, so nothing is refused.
private def other : Scope := { ok.scope with digest := 6 }
private def card (id order producer attempt : Nat) (result : Result) (evidence : Nat) (scope := ok.scope) : Row :=
  ⟨id, scope, if order = 0 then none else some order, producer, attempt, result, evidence⟩
def reused : List Row :=
  [ card 1 1 1 1 .pass 9, card 1 1 1 1 .fail 9, card 1 2 1 1 .pass 9, card 1 1 1 1 .pass 9 other,
    card 2 2 1 2 .pass 8, card 2 2 1 2 .fail 8, card 2 2 1 2 .fail 9, card 2 1 1 2 .fail 8, card 2 0 1 2 .fail 8, card 2 2 1 1 .fail 8,
    card 3 3 1 3 .pass 7, card 3 3 1 3 .fail 7, card 3 3 1 3 .other 7, card 3 3 2 1 .pass 7, card 3 3 1 3 .pass 8, card 3 3 1 3 .pass 0,
    card 4 1 1 1 .fail 6 other, card 0 1 1 4 .pass 5, card 5 1 0 4 .pass 5, card 6 1 1 0 .pass 5 ]
def distinct : List Row :=
  [ card 1 1 1 1 .pass 9, card 2 1 1 2 .fail 8, card 3 2 1 3 .pass 7, card 4 2 1 4 .fail 7, card 5 2 1 1 .fail 6, card 6 2 2 1 .fail 5,
    card 7 3 1 5 .pass 8, card 8 3 1 6 .pass 4, card 9 3 1 7 .other 3, card 10 0 1 8 .fail 2, card 11 4 1 9 .pass 0, card 12 4 2 9 .fail 1 other ]

-- The file is imported beside another `main`, so the table is written by `#eval` when P4_TABLE names a path.
def deliveries (out : IO.FS.Handle) (deck : List Row) : IO Unit := do
  let show_ (list : List Row) : IO Unit := do
    match deliver ok.scope list, history ok.scope list with
    | some v, some h => out.putStrLn (digit v ++ " " ++ " ".intercalate (h.map fun r => toString (deck.idxOf r)))
    | _, _ => out.putStrLn "x"
  show_ []
  for a in deck do show_ [a]
  for a in deck do for b in deck do show_ [a, b]
  for a in deck do for b in deck do for c in deck do show_ [a, b, c]
  for a in deck do for b in deck do for c in deck do for d in deck do show_ [a, b, c, d]

#eval show IO Unit from do
  if let some path := (← IO.getEnv "P4_TABLE") then
    IO.FS.withFile path .write fun out => do deliveries out reused; deliveries out distinct

end AssessRows

#print axioms AssessRows.accepted_iff
#print axioms AssessRows.delivery_is_a_set
#print axioms AssessRows.redelivery_counts_once
#print axioms AssessRows.arrival_order_is_irrelevant
#print axioms AssessRows.history_keeps_each_once
#print axioms AssessRows.changed_copy_refuses
#print axioms AssessRows.disputed_delivery_blocks
#print axioms AssessRows.pass_over_failure_is_a_later_run
