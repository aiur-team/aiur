---------------------------- MODULE CacheFill ----------------------------
\* One resource and visibility scope. A fill for the old generation is in flight.
\* history is the test oracle. The broker sees only its recovered fence.
CONSTANT Mode
VARIABLES history, fence, pending, cached
vars == <<history, fence, pending, cached>>

Init ==
  /\ history = "before" /\ fence = "old"
  /\ pending = {"old"} /\ cached = "old"

\* Invalidate before dispatch. The edit reply is lost.
Admit ==
  /\ history = "before" /\ history' = "unknown"
  /\ fence' = "blocked" /\ cached' = "empty"
  /\ UNCHANGED pending

Restart ==
  /\ history = "unknown" /\ history' = "restarted"
  /\ fence' = IF Mode = "forget" THEN "old" ELSE fence
  /\ UNCHANGED <<pending, cached>>

\* Confirm the edit, invalidate again and request one fresh fill.
Reconcile ==
  /\ history = "restarted" /\ history' = "settled"
  /\ fence' = "new" /\ cached' = "empty"
  /\ pending' = pending \cup {"new"}

Reply(g) ==
  /\ g \in pending /\ pending' = pending \ {g}
  /\ cached' = IF fence # "blocked" /\ (Mode = "unchecked" \/ g = fence)
                  THEN g ELSE cached
  /\ UNCHANGED <<history, fence>>

Next == Admit \/ Restart \/ Reconcile
        \/ (\E g \in pending : Reply(g))
        \/ /\ history = "settled" /\ pending = {} /\ UNCHANGED vars

\* Check the result against the actual edit history, independently of fence.
Current == cached = "empty" \/ (history = "before" /\ cached = "old")
                            \/ (history = "settled" /\ cached = "new")
\* Deliberately false. Require a run that drains both replies with fresh data.
NoRenewal == ~(pending = {} /\ cached = "new")
=============================================================================
