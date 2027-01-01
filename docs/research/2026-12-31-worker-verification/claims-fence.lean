/- Work Claims (BO-03): renewal, transfer, release, replacement and a late protected write.
   Mirrors transactLease, claim (without children), changeHolder and commitEffect's `publish`.
   Any number of works, holders, generations, operations and steps. The store clock may show anything.
   A request's `files` stand for its scopes after the source has sorted them and removed duplicates. -/
abbrev maxTime : Nat := 9007199254740991

structure Lease where
  gen : Nat
  holder : Nat
  exp : Nat
  files : List Nat
  deriving DecidableEq, Repr

inductive Act | acquire | release | renew | transfer (next : Nat)
  deriving DecidableEq, Repr

structure Req (n : Nat) where
  work : Fin n
  holder : Nat
  gen : Nat
  ttl : Nat
  files : List Nat
  act : Act
  deriving DecidableEq, Repr

inductive Res | grant (gen exp : Nat) | lost | conflict
  deriving DecidableEq, Repr

structure Effect (n : Nat) where
  work : Fin n
  holder : Nat
  gen : Nat
  file : Nat
  place : Option Nat
  digest : Nat
  deriving DecidableEq, Repr

inductive Access | publish | history | denied | unknown
  deriving DecidableEq, Repr
inductive Out | id | lost | conflict | uncertain
  deriving DecidableEq, Repr

/-- One repository. `log` is a ghost: the staged writes, newest first. -/
structure State (n : Nat) where
  leases : Fin n → Option Lease
  obs : Option Nat
  receipts : Nat → Option (Req n × Res)
  saved : Nat → Option (Effect n)
  log : List (Nat × Effect n)

def init (n : Nat) : State n := ⟨fun _ => none, none, fun _ => none, fun _ => none, []⟩

def genOf : Option Lease → Nat | none => 0 | some l => l.gen
def upd {n} {α : Type} (f : Fin n → Option α) (w : Fin n) (l : α) : Fin n → Option α := fun v => if v = w then some l else f v
def put {α : Type} (f : Nat → Option α) (k : Nat) (x : α) : Nat → Option α := fun j => if j = k then some x else f j

def reliable (obs : Option Nat) : Option Nat → Option Nat
  | none => none
  | some now => if now ≤ maxTime ∧ obs.getD 0 ≤ now then some now else none

def observed {n} (s : State n) (t : Option Nat) : State n :=
  match reliable s.obs t with | none => s | some now => { s with obs := some now }

def clear {n} (ls : Fin n → Option Lease) (r : Req n) (now : Nat) (v : Fin n) : Bool :=
  match ls v with
  | none => true
  | some l => !(decide (now < l.exp) && (decide (v = r.work) || l.files.any (fun f => decide (f ∈ r.files))))

/-- The lease that this request installs, or none if it loses. -/
def choose {n} (ls : Fin n → Option Lease) (r : Req n) (now : Nat) : Option Lease :=
  match r.act with
  | .acquire => if genOf (ls r.work) = r.gen ∧ ∀ v, clear ls r now v = true
      then some ⟨r.gen + 1, r.holder, now + r.ttl, r.files⟩ else none
  | act => match ls r.work with
    | none => none
    | some l => if l.gen = r.gen ∧ l.holder = r.holder ∧ now < l.exp ∧ r.files.length = l.files.length ∧ (∀ f ∈ r.files, f ∈ l.files)
      then match act with
        | .release => some { l with exp := now }
        | .transfer next => some ⟨l.gen + 1, next, now + r.ttl, r.files⟩
        | _ => some { l with exp := max l.exp (now + r.ttl) }
      else none

def valid {n} (r : Req n) : Bool :=
  !r.files.isEmpty && decide (0 < r.ttl ∧ r.ttl ≤ maxTime) && (match r.act with | .transfer x => decide (x ≠ r.holder) | _ => true)

def ask {n} (s : State n) (op : Nat) (r : Req n) (t : Option Nat) : State n × Res :=
  if valid r = false then (s, .conflict) else
  let s1 := observed s t
  match s.receipts op with
  | some (r0, res) => (s1, if r0 = r then res else .conflict)
  | none => match reliable s.obs t with
    | none => (s1, .conflict)
    | some now => if maxTime < now + r.ttl then (s1, .conflict) else
      match choose s.leases r now with
      | none => ({ s1 with receipts := put s.receipts op (r, .lost) }, .lost)
      | some l => ({ s1 with leases := upd s.leases r.work l, receipts := put s.receipts op (r, .grant l.gen l.exp) }, .grant l.gen l.exp)

def owns (l : Lease) {n} (e : Effect n) (now : Nat) : Prop :=
  l.holder = e.holder ∧ l.gen = e.gen ∧ now < l.exp ∧ e.file ∈ l.files ∧ (∀ p ∈ e.place.toList, p ∈ l.files)
instance (l : Lease) {n} (e : Effect n) (now : Nat) : Decidable (owns l e now) :=
  inferInstanceAs (Decidable (_ ∧ _ ∧ _ ∧ _ ∧ _))

def commit {n} (s : State n) (op : Nat) (e : Effect n) (a : Access) (t : Option Nat) : State n × Out :=
  if e.gen = 0 then (s, .conflict) else
  let s1 := observed s t
  match a with
  | .denied => (s1, .lost)
  | .unknown => (s1, .uncertain)
  | a => match s.saved op with
    | some e0 => (s1, if e0 = e then .id else .conflict)
    | none => if a = .history then (s1, .lost) else
      match reliable s.obs t with
      | none => (s1, .uncertain)
      | some now => match s.leases e.work with
        | none => (s1, .lost)
        | some l => if owns l e now
          then ({ s1 with saved := put s.saved op e, log := (op, e) :: s.log }, .id) else (s1, .lost)

inductive Event (n : Nat)
  | ask (op : Nat) (r : Req n) (t : Option Nat)
  | commit (op : Nat) (e : Effect n) (a : Access) (t : Option Nat)

def next {n} (s : State n) : Event n → State n
  | .ask op r t => (ask s op r t).1
  | .commit op e a t => (commit s op e a t).1
def run {n} (s : State n) (es : List (Event n)) : State n := es.foldl next s

/-- Latest time the store has saved. -/
def seen {n} (s : State n) : Nat := s.obs.getD 0

/-! ### One step -/
def Disj (a b : List Nat) : Prop := ∀ f, f ∈ a → f ∉ b

def Chosen {n} (ls : Fin n → Option Lease) (w : Fin n) (now : Nat) (L : Lease) : Prop :=
  (L.gen = genOf (ls w) + 1 ∧ ∀ v l, ls v = some l → now < l.exp → v ≠ w ∧ Disj l.files L.files) ∨
  (∃ l, ls w = some l ∧ now < l.exp ∧ (∀ f ∈ L.files, f ∈ l.files) ∧
    (L.gen = l.gen + 1 ∨ (L.gen = l.gen ∧ L.holder = l.holder)))

theorem choose_spec {n} {ls : Fin n → Option Lease} {r : Req n} {now L} (h : choose ls r now = some L) :
    Chosen ls r.work now L := by
  unfold choose at h
  cases ha : r.act <;> simp only [ha] at h
  case acquire =>
    split at h <;> simp at h
    rename_i hc
    obtain ⟨hg, hv⟩ := hc
    subst h
    refine Or.inl ⟨by simp [hg], fun v l hl hlt => ?_⟩
    have := hv v
    simp only [clear, hl] at this
    simp [hlt] at this
    exact ⟨this.1, fun f hf => this.2 f hf⟩
  all_goals
    cases hl : ls r.work with
    | none => simp [hl] at h
    | some l =>
      simp only [hl] at h
      split at h <;> simp at h
      rename_i hc
      subst h
      exact Or.inr ⟨l, hl, hc.2.2.1, by simp; try exact hc.2.2.2.2, by simp⟩

theorem reliable_some {obs t now} (h : reliable obs t = some now) : obs.getD 0 ≤ now := by
  unfold reliable at h; split at h
  · simp at h
  · split at h <;> simp at h; omega

theorem observed_seen {n} (s : State n) (t) : seen s ≤ seen (observed s t) := by
  unfold observed
  split
  · exact Nat.le_refl _
  · rename_i h; exact reliable_some h

theorem observed_same {n} (s : State n) (t) : (observed s t).leases = s.leases ∧ (observed s t).log = s.log ∧
    (observed s t).saved = s.saved ∧ (observed s t).receipts = s.receipts := by
  unfold observed; split <;> simp

theorem observed_now {n} {s : State n} {t now} (h : reliable s.obs t = some now) : seen (observed s t) = now := by
  simp [observed, h, seen]

/-- Everything that one step can do. -/
def Spec {n} (s s' : State n) : Prop :=
  seen s ≤ seen s' ∧
  ((s'.leases = s.leases ∧ s'.log = s.log ∧ s'.saved = s.saved) ∨
   (∃ w L, s'.leases = upd s.leases w L ∧ Chosen s.leases w (seen s') L ∧ s'.log = s.log ∧ s'.saved = s.saved) ∨
   (∃ op e l, s'.leases = s.leases ∧ s.saved op = none ∧ s'.saved = put s.saved op e ∧ s'.log = (op, e) :: s.log ∧
      s.leases e.work = some l ∧ owns l e (seen s')))

theorem next_spec {n} (s : State n) (ev : Event n) : Spec s (next s ev) := by
  have hs := fun t => observed_seen s t
  have hq := fun t => observed_same s t
  cases ev with
  | ask op r t =>
    simp only [next, ask]
    split
    · exact ⟨Nat.le_refl _, Or.inl ⟨rfl, rfl, rfl⟩⟩
    · split
      · exact ⟨hs t, Or.inl ⟨(hq t).1, (hq t).2.1, (hq t).2.2.1⟩⟩
      · split
        · exact ⟨hs t, Or.inl ⟨(hq t).1, (hq t).2.1, (hq t).2.2.1⟩⟩
        · rename_i now hr
          split
          · exact ⟨hs t, Or.inl ⟨(hq t).1, (hq t).2.1, (hq t).2.2.1⟩⟩
          · split
            · exact ⟨hs t, Or.inl ⟨(hq t).1, (hq t).2.1, (hq t).2.2.1⟩⟩
            · rename_i L hc
              refine ⟨hs t, Or.inr (Or.inl ⟨r.work, L, rfl, ?_, (hq t).2.1, (hq t).2.2.1⟩)⟩
              have := choose_spec hc
              rw [← observed_now hr] at this
              exact this
  | commit op e a t =>
    have idle : Spec s (observed s t) := ⟨hs t, Or.inl ⟨(hq t).1, (hq t).2.1, (hq t).2.2.1⟩⟩
    simp only [next, commit]
    split
    · exact ⟨Nat.le_refl _, Or.inl ⟨rfl, rfl, rfl⟩⟩
    · split
      · exact idle
      · exact idle
      · split
        · exact idle
        · rename_i hsv
          split
          · exact idle
          · split
            · exact idle
            · rename_i now hr
              split
              · exact idle
              · rename_i l hl
                split
                · rename_i ho
                  refine ⟨hs t, Or.inr (Or.inr ⟨op, e, l, (hq t).1, hsv, rfl, rfl, hl, ?_⟩)⟩
                  have := observed_now hr
                  simp only [seen] at this ⊢
                  rw [this]; exact ho
                · exact idle

/-! ### A generation that has ended never acts again -/

/-- Generation `g` of `w` was superseded, or the store has saved a time at or after its end. -/
def Over {n} (s : State n) (w : Fin n) (g : Nat) : Prop :=
  g < genOf (s.leases w) ∨ (genOf (s.leases w) = g ∧ ∀ l, s.leases w = some l → l.exp ≤ seen s)

/-- The logged writes of generation `g` of `w`, with repeats. -/
def writesOf {n} (w : Fin n) (g : Nat) (log : List (Nat × Effect n)) : List (Nat × Effect n) :=
  log.filter fun p => decide (p.2.work = w ∧ p.2.gen = g)

theorem gen_step {n} (s : State n) (ev) (w : Fin n) : genOf (s.leases w) ≤ genOf ((next s ev).leases w) := by
  obtain ⟨_, h | ⟨w', L, hl, hc, _⟩ | ⟨_, _, _, hl, _⟩⟩ := next_spec s ev
  · rw [h.1]; exact Nat.le_refl _
  · rw [hl]; unfold upd; split
    · rename_i he; subst he
      rcases hc with ⟨hg, _⟩ | ⟨l, h1, _, _, h2⟩
      · simp [genOf] at *; omega
      · simp [genOf, h1]; omega
    · exact Nat.le_refl _
  · rw [hl]; exact Nat.le_refl _

theorem over_step {n} {s : State n} {w g} (h : Over s w g) (ev) :
    Over (next s ev) w g ∧ writesOf w g (next s ev).log = writesOf w g s.log := by
  obtain ⟨hm, hh | ⟨w', L, hl, hc, hlog, _⟩ | ⟨op, e, l, hl, _, _, hlog, hw, ho⟩⟩ := next_spec s ev
  · obtain ⟨h1, h2, _⟩ := hh
    refine ⟨?_, by rw [h2]⟩
    unfold Over; rw [h1]
    exact h.imp id (fun ⟨a, b⟩ => ⟨a, fun l q => Nat.le_trans (b l q) hm⟩)
  · refine ⟨?_, by rw [hlog]⟩
    have hg := gen_step s ev w
    by_cases he : w = w'
    · subst he
      rcases h with h | ⟨h, hx⟩
      · exact Or.inl (by omega)
      · left
        rw [hl]; simp only [upd, ite_true, genOf]
        rcases hc with ⟨h1, _⟩ | ⟨l, h1, h2, _⟩
        · omega
        · have := hx l h1; omega
    · unfold Over; rw [hl]; simp only [upd, he, ite_false]
      exact h.imp id (fun ⟨a, b⟩ => ⟨a, fun l q => Nat.le_trans (b l q) hm⟩)
  · constructor
    · unfold Over; rw [hl]
      exact h.imp id (fun ⟨a, b⟩ => ⟨a, fun l q => Nat.le_trans (b l q) hm⟩)
    · have no : ¬(e.work = w ∧ e.gen = g) := by
        rintro ⟨rfl, hg'⟩
        obtain ⟨_, h2, h3, _⟩ := ho
        rcases h with h | ⟨_, hx⟩
        · simp [hw, genOf] at h; omega
        · have := hx l hw; omega
      rw [hlog]; simp [writesOf, no]

/-- MAIN. After a generation is `Over`, no later history of requests, with any
    clock samples and any retries, changes the list of its writes, and it never becomes live again. -/
theorem ended_generation_never_writes {n} {s : State n} {w g} (h : Over s w g) (es : List (Event n)) :
    Over (run s es) w g ∧ writesOf w g (run s es).log = writesOf w g s.log := by
  induction es generalizing s with
  | nil => exact ⟨h, rfl⟩
  | cons ev es ih =>
    have h1 := over_step h ev
    have h2 := ih h1.1
    exact ⟨h2.1, h2.2.trans h1.2⟩

/-! ### Invariants of every reachable state -/
structure Safe {n} (s : State n) : Prop where
  /-- Leases that are live at the latest saved time never share a file. -/
  apart : ∀ v w a b, v ≠ w → s.leases v = some a → s.leases w = some b → seen s < a.exp → seen s < b.exp → Disj a.files b.files
  /-- No write is ahead of its lease, and a write of the present generation is by the present holder. -/
  behind : ∀ p ∈ s.log, ∃ l, s.leases p.2.work = some l ∧ (p.2.gen < l.gen ∨ (p.2.gen = l.gen ∧ p.2.holder = l.holder))
  /-- Newest first: a write never follows one of a later generation. One generation has one writer. -/
  ordered : s.log.Pairwise fun later earlier => later.2.work = earlier.2.work →
    earlier.2.gen < later.2.gen ∨ (earlier.2.gen = later.2.gen ∧ earlier.2.holder = later.2.holder)
  /-- Each operation is staged at most once. -/
  once : s.log.Pairwise fun a b => a.1 ≠ b.1
  kept : ∀ p ∈ s.log, s.saved p.1 = some p.2
  backed : ∀ op e, s.saved op = some e → (op, e) ∈ s.log

theorem inv_init (n) : Safe (init n) := by constructor <;> simp [init]

theorem inv_step {n} {s : State n} (h : Safe s) (ev) : Safe (next s ev) := by
  obtain ⟨hm, hh | ⟨w', L, hl, hc, hlog, hsv⟩ | ⟨op, e, l, hl, hnew, hsv, hlog, hw, ho⟩⟩ := next_spec s ev
  · obtain ⟨h1, h2, h3⟩ := hh
    refine ⟨?_, by rw [h1, h2]; exact h.behind, by rw [h2]; exact h.ordered, by rw [h2]; exact h.once, by rw [h2, h3]; exact h.kept, by rw [h2, h3]; exact h.backed⟩
    rw [h1]; intro v w a b hne ha hb la lb
    exact h.apart v w a b hne ha hb (by omega) (by omega)
  · -- A new lease against any other live lease.
    have other : ∀ v a, v ≠ w' → s.leases v = some a → seen (next s ev) < a.exp → Disj a.files L.files := by
      intro v a hne ha la
      rcases hc with ⟨_, hc⟩ | ⟨l, h1, h2, h3, _⟩
      · exact (hc v a ha la).2
      · intro f hf hf'
        exact h.apart v w' a l hne ha h1 (by omega) (by omega) f hf (h3 f hf')
    refine ⟨?_, ?_, by rw [hlog]; exact h.ordered, by rw [hlog]; exact h.once, by rw [hlog, hsv]; exact h.kept, by rw [hlog, hsv]; exact h.backed⟩
    · rw [hl]; intro v w a b hne ha hb la lb
      by_cases hv : v = w' <;> by_cases hw : w = w' <;> simp only [upd, hv, hw, ite_true, ite_false] at ha hb
      · exact absurd (hv.trans hw.symm) hne
      · simp at ha; subst ha
        exact fun f h1 h2 => other w b hw hb lb f h2 h1
      · simp at hb; subst hb; exact other v a hv ha la
      · exact h.apart v w a b hne ha hb (by omega) (by omega)
    · rw [hlog, hl]; intro p hp
      obtain ⟨l, h1, h2⟩ := h.behind p hp
      by_cases hv : p.2.work = w'
      · refine ⟨L, by simp [upd, hv], ?_⟩
        rw [hv] at h1
        rcases hc with ⟨hg, _⟩ | ⟨l', h1', _, _, hg⟩
        · simp [h1, genOf] at hg; omega
        · rw [h1] at h1'; simp at h1'; subst h1'
          rcases hg with hg | ⟨hg, hh⟩
          · omega
          · rw [hg, hh]; exact h2
      · exact ⟨l, by simp [upd, hv, h1], h2⟩
  · obtain ⟨o1, o2, o3, _⟩ := ho
    refine ⟨?_, ?_, ?_, ?_, ?_, ?_⟩
    · rw [hl]; intro v w a b hne ha hb la lb
      exact h.apart v w a b hne ha hb (by omega) (by omega)
    · rw [hlog, hl]; intro p hp
      rcases List.mem_cons.mp hp with rfl | hp
      · exact ⟨l, hw, Or.inr ⟨o2.symm, o1.symm⟩⟩
      · exact h.behind p hp
    · rw [hlog]; refine List.pairwise_cons.mpr ⟨fun p hp hwork => ?_, h.ordered⟩
      obtain ⟨l', h1, h2⟩ := h.behind p hp
      simp only at hwork
      rw [← hwork, hw] at h1; simp at h1; subst h1
      simp only; rw [← o2, ← o1]; exact h2
    · rw [hlog]; refine List.pairwise_cons.mpr ⟨fun p hp heq => ?_, h.once⟩
      have := h.kept p hp
      simp only at heq
      rw [← heq, hnew] at this; simp at this
    · rw [hlog, hsv]; intro p hp
      rcases List.mem_cons.mp hp with rfl | hp
      · simp [put]
      · have := h.kept p hp
        simp only [put]; split
        · rename_i heq; rw [heq, hnew] at this; simp at this
        · exact this
    · rw [hlog, hsv]; intro op' e' hs
      simp only [put] at hs
      split at hs
      · rename_i heq; simp at hs; subst hs; subst heq; exact List.mem_cons_self
      · exact List.mem_cons_of_mem _ (h.backed op' e' hs)

theorem reachable_inv {n} (es : List (Event n)) : Safe (run (init n) es) := by
  suffices ∀ s : State n, Safe s → Safe (run s es) from this _ (inv_init n)
  induction es with
  | nil => exact fun _ h => h
  | cons ev es ih => exact fun s h => ih _ (inv_step h ev)

/-- One generation never changes hands, and generations never go back. -/
theorem generation_has_one_holder {n} (s : State n) (es : List (Event n)) (w : Fin n) (a : Lease) (h : s.leases w = some a) :
    ∃ b, (run s es).leases w = some b ∧ (a.gen < b.gen ∨ (a.gen = b.gen ∧ a.holder = b.holder)) := by
  induction es generalizing s a with
  | nil => exact ⟨a, h, Or.inr ⟨rfl, rfl⟩⟩
  | cons ev es ih =>
    have : ∃ b, (next s ev).leases w = some b ∧ (a.gen < b.gen ∨ (a.gen = b.gen ∧ a.holder = b.holder)) := by
      obtain ⟨_, hh | ⟨w', L, hl, hc, _⟩ | ⟨_, _, _, hl, _⟩⟩ := next_spec s ev
      · rw [hh.1]; exact ⟨a, h, Or.inr ⟨rfl, rfl⟩⟩
      · rw [hl]; by_cases hv : w = w'
        · subst hv; refine ⟨L, by simp [upd], ?_⟩
          rcases hc with ⟨hg, _⟩ | ⟨l', h1', _, _, hg⟩
          · simp [h, genOf] at hg; omega
          · rw [h] at h1'; simp at h1'; subst h1'
            rcases hg with hg | ⟨hg, hh⟩
            · omega
            · exact Or.inr ⟨hg.symm, hh.symm⟩
        · exact ⟨a, by simp [upd, hv, h], Or.inr ⟨rfl, rfl⟩⟩
      · rw [hl]; exact ⟨a, h, Or.inr ⟨rfl, rfl⟩⟩
    obtain ⟨b, hb, h1⟩ := this
    obtain ⟨c, hc, h2⟩ := ih _ _ hb
    refine ⟨c, hc, ?_⟩
    rcases h1 with h1 | ⟨h1, h1'⟩ <;> rcases h2 with h2 | ⟨h2, h2'⟩
    · omega
    · omega
    · omega
    · exact Or.inr ⟨h1.trans h2, h1'.trans h2'⟩

theorem accepted_is_logged {n} {s : State n} (h : Safe s) {op e a t} (hid : (commit s op e a t).2 = .id) :
    (op, e) ∈ (commit s op e a t).1.log := by
  have hq := (observed_same s t).2.1
  have hb := h.backed op e
  unfold commit at hid ⊢
  (repeat' split) <;> simp_all

/-- A late completion of an ended generation is accepted only as history: its write landed before the end. -/
theorem late_completion_is_history {n} (pre post : List (Event n)) (op : Nat) (e : Effect n) (a : Access) (t : Option Nat)
    (h : Over (run (init n) pre) e.work e.gen) (hid : (commit (run (init n) (pre ++ post)) op e a t).2 = .id) :
    (op, e) ∈ (run (init n) pre).log := by
  have h1 := accepted_is_logged (reachable_inv (pre ++ post)) hid
  have h2 := (ended_generation_never_writes h (post ++ [.commit op e a t])).2
  simp only [run, List.foldl_append, List.foldl_cons, List.foldl_nil, next] at h1 h2
  have m : (op, e) ∈ writesOf e.work e.gen (commit (run (init n) (pre ++ post)) op e a t).1.log := by
    simpa [writesOf, run, List.foldl_append] using h1
  simp only [run, List.foldl_append] at m
  rw [h2] at m
  exact (List.mem_filter.mp m).1

/-! ### The rules permit work, and the clock guard matters -/
def take : Req 1 := ⟨0, 1, 0, 2, [1], .acquire⟩
def give (from_ to g : Nat) : Req 1 := ⟨0, from_, g, 2, [1], .transfer to⟩
def push (h g : Nat) : Effect 1 := ⟨0, h, g, 1, none, 1⟩
example : (commit (run (init 1) [.ask 1 take (some 0)]) 1 (push 1 1) .publish (some 1)).2 = .id := by decide
-- Transfer away and back: holder 1 has generation 3. Its own generation 1 is refused, generation 3 can write.
example : let s := run (init 1) [.ask 1 take (some 0), .ask 2 (give 1 2 1) (some 0), .ask 3 (give 2 1 2) (some 0)]
    (commit s 1 (push 1 1) .publish (some 1)).2 = .lost ∧ (commit s 1 (push 1 3) .publish (some 1)).2 = .id := by decide
-- The end is seen, then the clock goes back.
example : let s := run (init 1) [.ask 1 take (some 0), .ask 1 take (some 2)]
    (commit s 1 (push 1 1) .publish (some 1)).2 = .uncertain ∧
    (commit { s with obs := some 0 } 1 (push 1 1) .publish (some 1)).2 = .id := by decide

/-- The premises that the replay uses: before the first reliable sample no lease and no receipt is stored.
The statement does not cover saved effects. -/
theorem nothing_before_first_sample {n} (es : List (Event n)) :
    (run (init n) es).obs = none → (∀ w, (run (init n) es).leases w = none) ∧ ∀ op, (run (init n) es).receipts op = none := by
  suffices ∀ s : State n, (s.obs = none → (∀ w, s.leases w = none) ∧ ∀ op, s.receipts op = none) →
      ((run s es).obs = none → (∀ w, (run s es).leases w = none) ∧ ∀ op, (run s es).receipts op = none) from
    this _ (by simp [init])
  induction es with
  | nil => exact fun _ h => h
  | cons ev es ih =>
    intro s h; apply ih
    cases ev with
    | ask op r t =>
      simp only [next, ask, observed]
      cases hr : reliable s.obs t <;> simp only <;> (repeat' split) <;> simp_all
    | commit op e a t =>
      simp only [next, commit, observed]
      cases hr : reliable s.obs t <;> simp only <;> (repeat' split) <;> simp_all

#print axioms ended_generation_never_writes
#print axioms reachable_inv
#print axioms generation_has_one_holder
#print axioms nothing_before_first_sample
#print axioms late_completion_is_history
