------------------------- MODULE AttemptAdmission -------------------------
EXTENDS Naturals, FiniteSets
\* BO-01 / V1-01-A. Admission of one reserved attempt by reserveAttempt.
\* Callers 1 and 2 hold the same payload, caller 3 a different one. Each may
\* call twice. Another caller can run between the SELECT and the UPDATE.
\* Admission is a saved decision. No provider start exists in this model.
CONSTANTS Conditional,  \* UPDATE ... AND binding IS NULL
          SavedFirst    \* look for the saved admission before checking grants
Callers == {1, 2, 3}
Payload == <<1, 1, 2>>
VARIABLES binding, bound, wins, grant, pc, out, tries, won
vars == <<binding, bound, wins, grant, pc, out, tries, won>>

Init == /\ binding = 0 /\ bound = {} /\ wins = 0 /\ grant = TRUE
        /\ pc = [c \in Callers |-> "idle"]
        /\ out = [c \in Callers |-> "none"]
        /\ tries = [c \in Callers |-> 2]
        /\ won = [c \in Callers |-> FALSE]

Saved(c) == IF binding = Payload[c] THEN "again" ELSE "conflict"
Answer(c, a) == pc' = [pc EXCEPT ![c] = "out"] /\ out' = [out EXCEPT ![c] = a]

Read(c) ==
  /\ pc[c] = "idle" /\ tries[c] > 0
  /\ tries' = [tries EXCEPT ![c] = @ - 1]
  /\ IF SavedFirst
       THEN IF binding # 0 THEN Answer(c, Saved(c))
            ELSE IF ~grant THEN Answer(c, "denied")
            ELSE pc' = [pc EXCEPT ![c] = "write"] /\ UNCHANGED out
       ELSE IF ~grant THEN Answer(c, "denied")
            ELSE IF binding # 0 THEN Answer(c, Saved(c))
            ELSE pc' = [pc EXCEPT ![c] = "write"] /\ UNCHANGED out
  /\ UNCHANGED <<binding, bound, wins, grant, won>>

Write(c) ==
  /\ pc[c] = "write"
  /\ IF binding = 0 \/ ~Conditional
       THEN /\ binding' = Payload[c]
            /\ bound' = bound \cup {Payload[c]}
            /\ wins' = wins + 1
            /\ won' = [won EXCEPT ![c] = TRUE]
            /\ Answer(c, "won")
       ELSE Answer(c, Saved(c)) /\ UNCHANGED <<binding, bound, wins, won>>
  /\ UNCHANGED <<grant, tries>>

\* The reply arrives and the caller stops, or it is lost and the caller may retry.
Reply(c) == /\ pc[c] = "out" /\ pc' = [pc EXCEPT ![c] = "done"]
            /\ UNCHANGED <<binding, bound, wins, grant, out, tries, won>>
Lose(c) == /\ pc[c] = "out" /\ pc' = [pc EXCEPT ![c] = "idle"]
           /\ UNCHANGED <<binding, bound, wins, grant, out, tries, won>>
Revoke == /\ grant /\ grant' = FALSE
          /\ UNCHANGED <<binding, bound, wins, pc, out, tries, won>>

Next == Revoke \/ \E c \in Callers : Read(c) \/ Write(c) \/ Reply(c) \/ Lose(c)

AtMostOneAdmission == wins <= 1
OnePayload == Cardinality(bound) <= 1
\* If a retry returns after its own admission, it is never told "denied" or "conflict".
\* This does not say that a retry returns.
LostReplyIsRecovered == \A c \in Callers : won[c] /\ pc[c] = "out" => out[c] \in {"won", "again"}
\* Negative controls. The guarded model must break both.
NothingAdmitted == wins = 0
\* Grant evidence is checked before the write, so it can be stale at the write.
GrantHeldAtWrite == [][wins' > wins => grant]_vars
Spec == Init /\ [][Next]_vars
=============================================================================
