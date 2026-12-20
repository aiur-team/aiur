--------------------------- MODULE LeaseExpiry ---------------------------
EXTENDS Naturals
\* One protected destination. A delayed request already matched generation 4.
\* No transfer. Authority time can reach expiry while the caller still sees 9.
CONSTANT Mode
VARIABLES now, link, pending, receipts
vars == <<now, link, pending, receipts>>
Init == now = 9 /\ link = "up" /\ pending = TRUE /\ receipts = {}

Expire ==
  /\ now = 9 /\ now' = 10
  /\ UNCHANGED <<link, pending, receipts>>

\* A partition prevents the destination from checking the grant.
Disconnect ==
  /\ link = "up" /\ link' = "cut"
  /\ UNCHANGED <<now, pending, receipts>>

Reconnect ==
  /\ link = "cut" /\ link' = "restored"
  /\ UNCHANGED <<now, pending, receipts>>

\* The request arrives once. A permitted effect and receipt commit together.
\* Record the actual authority time and link at the effect for the observer.
Deliver ==
  /\ pending /\ pending' = FALSE
  /\ LET connected == link # "cut"
         clock == IF Mode = "caller" \/ ~connected THEN 9 ELSE now
         permit == (connected \/ Mode = "cached") /\ clock < 10
     IN receipts' = IF permit THEN {<<4, now, link>>} ELSE {}
  /\ UNCHANGED <<now, link>>

Next == Expire \/ Disconnect \/ Reconnect \/ Deliver
        \/ /\ ~pending /\ now = 10 /\ link = "restored" /\ UNCHANGED vars

\* Earlier valid receipts remain legitimate after time advances.
Authorized == receipts \subseteq {<<4, 9, "up">>, <<4, 9, "restored">>}
\* Deliberately false. A recovered destination can act before expiry.
NoRecovery == <<4, 9, "restored">> \notin receipts
=============================================================================
