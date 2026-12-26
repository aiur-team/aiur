---------------------------- MODULE ClaimGrants ----------------------------
EXTENDS Naturals, Sequences
\* BO-03 / V1-03-A. Every decision of claim() for ten fixed requests on one repository.
\* Work 1 needs file 1. Work 2 needs files 1 and 2. Work 3 needs file 3.
\* Any request can arrive in any order and any number of times.
CONSTANTS Atomic,     \* the store runs read, decision and write as one step
          Overlap,    \* compare files with other live leases
          TimeBack    \* the store's clock may step back
\*          work holder gen ttl action files
Ops == << <<1, 1, 0, 2, "acquire", {1}>>,
          <<1, 2, 0, 2, "acquire", {1}>>,
          <<2, 2, 0, 2, "acquire", {1, 2}>>,
          <<1, 2, 1, 2, "acquire", {1}>>,
          <<3, 2, 0, 1, "acquire", {3}>>,
          <<1, 1, 1, 2, "release", {1}>>,
          <<1, 2, 1, 2, "release", {1}>>,
          <<2, 2, 1, 1, "child", {1}>>,
          <<2, 2, 1, 1, "child", {1}>>,
          <<2, 2, 1, 1, "child", {2}>> >>
Works == 1..3
Files == << {1}, {1, 2}, {3} >>
Kids == 8..10
End == 2
VARIABLES now, gen, holder, exp, kids, receipts, pending
lease == <<gen, holder, exp, kids>>
vars == <<now, gen, holder, exp, kids, receipts, pending>>
\* A receipt is <<result, generation, expiry>>. 0 none, 1 granted, 2 lost.

Init == /\ now = 0 /\ gen = <<0, 0, 0>> /\ holder = <<0, 0, 0>> /\ exp = <<0, 0, 0>>
        /\ kids = <<0, 0, 0>>
        /\ receipts = [o \in 1..Len(Ops) |-> <<0, 0, 0>>]
        /\ pending = <<>>

Min(a, b) == IF a < b THEN a ELSE b
Live(w) == gen[w] > 0 /\ now < exp[w]
Lost == <<2, 0, 0>>
Decide(o) ==
  LET q == Ops[o]
      w == q[1]
  IN IF gen[w] # q[3] THEN Lost
     ELSE IF q[5] = "acquire"
       THEN IF \E v \in Works : Live(v) /\ (v = w \/ (Overlap /\ Files[v] \cap q[6] # {}))
              THEN Lost ELSE <<1, q[3] + 1, now + q[4]>>
     ELSE IF holder[w] # q[2] \/ ~Live(w) THEN Lost
     ELSE IF q[5] = "release" THEN <<1, gen[w], now>>
     ELSE IF \E k \in Kids : kids[k - 7] = 1 /\ (k = o \/ Ops[k][6] \cap q[6] # {})
       THEN Lost ELSE <<1, gen[w], Min(exp[w], now + q[4])>>

Apply(o, r) ==
  LET q == Ops[o]
      w == q[1]
  IN /\ receipts' = [receipts EXCEPT ![o] = r]
     /\ IF r[1] = 2 THEN UNCHANGED lease
        ELSE CASE q[5] = "acquire" ->
                    /\ gen' = [gen EXCEPT ![w] = r[2]] /\ exp' = [exp EXCEPT ![w] = r[3]]
                    /\ holder' = [holder EXCEPT ![w] = q[2]]
                    /\ kids' = IF w = 2 THEN <<0, 0, 0>> ELSE kids
               [] q[5] = "release" -> exp' = [exp EXCEPT ![w] = r[3]] /\ UNCHANGED <<gen, holder, kids>>
               [] OTHER -> kids' = [kids EXCEPT ![o - 7] = 1] /\ UNCHANGED <<gen, holder, exp>>

\* A repeated request returns its first receipt and changes no lease.
Deliver(o) == /\ Atomic
              /\ IF receipts[o][1] # 0
                   THEN UNCHANGED <<gen, holder, exp, kids, receipts>>
                   ELSE Apply(o, Decide(o))
              /\ UNCHANGED <<now, pending>>
\* Broken store: decide on a snapshot, write later. One request waits at a time.
Hold(o) == /\ ~Atomic /\ pending = <<>> /\ receipts[o][1] = 0
           /\ pending' = <<o, Decide(o)>>
           /\ UNCHANGED <<now, gen, holder, exp, kids, receipts>>
Late == /\ pending # <<>> /\ Apply(pending[1], pending[2]) /\ pending' = <<>> /\ UNCHANGED now
Meanwhile(o) == /\ pending # <<>> /\ o # pending[1] /\ receipts[o][1] = 0
                /\ Apply(o, Decide(o)) /\ UNCHANGED <<now, pending>>
Tick == /\ now < End /\ now' = now + 1
        /\ UNCHANGED <<gen, holder, exp, kids, receipts, pending>>
Back == /\ TimeBack /\ now > 0 /\ now' = now - 1
        /\ UNCHANGED <<gen, holder, exp, kids, receipts, pending>>
Next == Tick \/ Back \/ Late \/ \E o \in 1..Len(Ops) : Deliver(o) \/ Hold(o) \/ Meanwhile(o)
Spec == Init /\ [][Next]_vars

\* Two live leases never share a file.
Exclusive == \A v, w \in Works : v # w /\ Live(v) /\ Live(w) => Files[v] \cap Files[w] = {}
\* Of all acquisitions of one work at one generation, at most one is granted.
OneWinner == \A a, b \in 1..5 : a # b /\ Ops[a][1] = Ops[b][1] /\ Ops[a][3] = Ops[b][3]
               => ~(receipts[a][1] = 1 /\ receipts[b][1] = 1)
KidsDisjoint == \A a, b \in Kids : a # b /\ kids[a - 7] = 1 /\ kids[b - 7] = 1
                  => Ops[a][6] \cap Ops[b][6] = {}
GenerationsGrow == [][\A w \in Works : gen'[w] >= gen[w]]_vars
ReceiptsStay == [][\A o \in 1..Len(Ops) : receipts[o][1] # 0 => receipts'[o] = receipts[o]]_vars
\* Negative controls. The guarded model must break both.
NoSecondOwner == gen[1] < 2
NoSharedWork == ~(Live(2) /\ Live(3))
=============================================================================
