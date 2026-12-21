import TicketImpact

-- A ticket has alternative steps. Each step has its own eligibility and blockers.
-- The caller has already validated coverage and grouped distinct ticket generations.
namespace Impact.Grouped

abbrev Ticket := List Row

def runnable (step : Row) : Bool := decide (ready step ≠ 0)
def newlyRunnable (t : Nat) (step : Row) : Bool := decide (credit t step ≠ 0)

def counts (ticket : Ticket) : Nat := if ticket.any runnable then 1 else 0

def gain (t : Nat) (ticket : Ticket) : Nat :=
  if !ticket.any runnable && ticket.any (newlyRunnable t) then 1 else 0

private theorem availability (t : Nat) (ticket : Ticket) :
    (ticket.map (deliver t)).any runnable =
      (ticket.any runnable || ticket.any (newlyRunnable t)) := by
  induction ticket with
  | nil => rfl
  | cons step rest ih =>
    have h : runnable (deliver t step) = (runnable step || newlyRunnable t step) := by
      simp [runnable, newlyRunnable, row_delta]
    simp only [List.map_cons, List.any_cons, ih, h]
    ac_rfl

theorem one_ticket (t : Nat) (ticket : Ticket) :
    counts (ticket.map (deliver t)) = counts ticket + gain t ticket := by
  simp only [counts, gain, availability]
  cases ticket.any runnable <;> cases ticket.any (newlyRunnable t) <;> rfl

theorem exact_gain (t : Nat) (tickets : List Ticket) :
    (tickets.map (fun ticket => counts (ticket.map (deliver t)))).sum =
    (tickets.map counts).sum + (tickets.map (gain t)).sum := by
  induction tickets with
  | nil => rfl
  | cons ticket rest ih =>
    simp only [List.map_cons, List.sum_cons]
    rw [ih, one_ticket]
    ac_rfl

-- Two steps released by one target count once. An already-ready sibling counts zero.
example : gain 4 [⟨true, [4, 4]⟩, ⟨true, [4]⟩] = 1 := by decide
example : gain 4 [⟨true, []⟩, ⟨true, [4]⟩] = 0 := by decide
-- Alternatives differ from conjunctive prerequisites and independent holds.
example : gain 4 [⟨true, [4]⟩, ⟨true, [5]⟩] = 1 := by decide
example : gain 4 [⟨true, [4, 5]⟩] = 0 := by decide
example : gain 4 [⟨false, [4]⟩, ⟨true, [5]⟩] = 0 := by decide

end Impact.Grouped

#print axioms Impact.Grouped.exact_gain
