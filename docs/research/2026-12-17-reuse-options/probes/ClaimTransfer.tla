--------------------------- MODULE ClaimTransfer ---------------------------
EXTENDS Naturals
\* One destination. Each generation can send one operation with its own identity.
\* A transfer can happen after a request observes the current grant.
CONSTANT AtCommit
Owners == {4, 5}
VARIABLES current, pending, observed, visible, receipts
vars == <<current, pending, observed, visible, receipts>>

Init ==
  /\ current = 4
  /\ pending = {}
  /\ observed = {}
  /\ visible = 0
  /\ receipts = {}

Observe(owner) ==
  /\ current = owner
  /\ owner \notin observed
  /\ observed' = observed \cup {owner}
  /\ pending' = pending \cup {owner}
  /\ UNCHANGED <<current, visible, receipts>>

Transfer ==
  /\ current = 4
  /\ current' = 5
  /\ UNCHANGED <<pending, observed, visible, receipts>>

Commit(owner) ==
  /\ owner \in pending
  /\ pending' = pending \ {owner}
  /\ IF AtCommit /\ owner # current
        THEN UNCHANGED <<visible, receipts>>
        ELSE /\ visible' = owner
             /\ receipts' = receipts \cup {<<owner, current>>}
  /\ UNCHANGED <<current, observed>>

Next == Transfer \/ \E owner \in Owners : Observe(owner) \/ Commit(owner)
Spec == Init /\ [][Next]_vars

\* Retain the grant observed at publication in the model only. A transfer
\* does not invalidate a legitimate receipt created before it happened.
CurrentWhenCommitted == \A pair \in receipts : pair[1] = pair[2]
NoReversion == <<5, 5>> \in receipts => visible = 5
\* Negative control. The guarded system must actually permit publication.
NoNewResult == visible # 5
=============================================================================
