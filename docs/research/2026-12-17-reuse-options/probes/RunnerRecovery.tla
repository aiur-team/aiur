-------------------------- MODULE RunnerRecovery --------------------------
EXTENDS Naturals
\* One fixed reservation key, intent and payload. One original caller,
\* two independent reconnects. Each send can arrive late or disappear.
CONSTANT Mode
Readers == {"first", "second"}
VARIABLES pending, unseen, starts, found
vars == <<pending, unseen, starts, found>>

Init == /\ pending = {"original"}
        /\ unseen = Readers
        /\ starts = 0
        /\ found = FALSE

\* A provider can start work without returning a receipt.
Deliver(id) ==
  /\ id \in pending
  /\ pending' = pending \ {id}
  /\ starts' = IF Mode = "keyed" /\ starts > 0 THEN starts ELSE starts + 1
  /\ UNCHANGED <<unseen, found>>

Lose(id) ==
  /\ id \in pending
  /\ pending' = pending \ {id}
  /\ UNCHANGED <<starts, unseen, found>>

\* Exact lookup finds an accepted request. An absent result while the
\* original is still in transit cannot establish that it will never arrive.
Read(id, reachable) ==
  /\ id \in unseen
  /\ unseen' = unseen \ {id}
  /\ LET hit == reachable /\ starts > 0
         resend == ~found /\ ~hit /\ (Mode = "blind" \/ Mode = "keyed" \/
                                      (Mode = "missing" /\ reachable))
     IN /\ found' = (found \/ hit)
        /\ pending' = IF resend THEN pending \cup {id} ELSE pending
  /\ UNCHANGED starts

Next == \/ \E id \in pending : Deliver(id) \/ Lose(id)
        \/ \E id \in unseen, ok \in BOOLEAN : Read(id, ok)
        \/ /\ pending = {} /\ unseen = {} /\ UNCHANGED vars

AtMostOne == starts <= 1
HonestLookup == found => starts > 0
\* Deliberately stronger claim to expose the cost of refusing to resubmit.
AlwaysStarted == (pending = {} /\ unseen = {}) => starts > 0
=============================================================================
