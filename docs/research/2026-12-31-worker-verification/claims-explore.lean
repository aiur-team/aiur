import ClaimFence
import Std.Data.HashMap
/- Prints every reachable state of a fixed set of requests and every step from it, using the proved `ask` and `commit`. -/
abbrev N := 2
def reqs : Array (Nat × Req N) := #[
  (1, ⟨0, 1, 0, 2, [1], .acquire⟩), (1, ⟨0, 1, 0, 1, [1], .acquire⟩),
  (2, ⟨1, 2, 0, 2, [1, 2], .acquire⟩), (3, ⟨0, 1, 1, 2, [1], .renew⟩), (4, ⟨0, 1, 1, 2, [1], .transfer 2⟩),
  (5, ⟨0, 1, 1, 2, [1], .release⟩), (6, ⟨0, 2, 1, 2, [1], .acquire⟩), (7, ⟨0, 2, 2, 2, [1], .transfer 1⟩),
  (3, ⟨0, 1, 1, 1, [1], .renew⟩)]
def effs : Array (Nat × Effect N) := #[
  (1, ⟨0, 1, 1, 1, none, 1⟩), (1, ⟨0, 2, 2, 1, none, 1⟩), (2, ⟨0, 1, 3, 1, none, 1⟩)]
def times : List (Option Nat) := [none, some 0, some 1, some 2, some 3]
def events : Array (Event N) := Id.run do
  let mut out := #[]
  for (op, r) in reqs do for t in times do out := out.push (.ask op r t)
  for (op, e) in effs do for t in times do out := out.push (.commit op e .publish t)
  for a in [Access.history, .denied, .unknown] do for t in times do out := out.push (.commit 1 ⟨0, 1, 1, 1, none, 1⟩ a t)
  return out

def res : Res → String | .grant g e => s!"\"{g}:{e}\"" | .lost => "\"lost\"" | .conflict => "\"conflict\""
def out : Out → String | .id => "\"id\"" | .lost => "\"lost\"" | .conflict => "\"conflict\"" | .uncertain => "\"uncertain\""
def opt {α} (f : α → String) : Option α → String | none => "null" | some a => f a
def lease (l : Lease) := s!"[{l.gen},{l.holder},{l.exp},{l.files}]"
def show_ (s : State N) : String :=
  let r := (List.range 8).tail.map fun op => opt (fun (r, x) => s!"[{(reqs.findIdx? (· == (op, r))).get!},{res x}]") (s.receipts op)
  let e := [1, 2].map fun op => opt (fun e => toString (effs.findIdx? (· == (op, e))).get!) (s.saved op)
  s!"[{opt toString s.obs},[{opt lease (s.leases 0)},{opt lease (s.leases 1)}],{r},{e}]"
/-- Same state with tables in place of nested closures. The ghost log only grows, so its last step is read before this. -/
def flat (s : State N) : State N :=
  let l0 := s.leases 0; let l1 := s.leases 1
  let r := ((List.range 8).map s.receipts).toArray; let e := ((List.range 3).map s.saved).toArray
  { s with leases := fun v => if v = 0 then l0 else l1, receipts := fun k => r.getD k none, saved := fun k => e.getD k none, log := [] }
def apply (s : State N) : Event N → State N × String
  | .ask op r t => let (s, x) := ask s op r t; (s, res x)
  | .commit op e a t => let (s, x) := commit s op e a t; (s, out x)

instance : Inhabited (State N) := ⟨init N⟩

def main : IO Unit := do
  let mut ids : Std.HashMap String Nat := {}
  let mut queue := #[init N]
  ids := ids.insert (show_ (init N)) 0
  let mut i := 0
  let stdout ← IO.getStdout
  while i < queue.size do
    let s := queue[i]!
    let mut row := s!"[{show_ s},["
    let mut first := true
    for ev in events do
      let (s', x) := apply s ev
      let key := show_ s'
      let id ← match ids[key]? with
        | some id => pure id
        | none => do let id := queue.size; ids := ids.insert key id; queue := queue.push (flat s'); pure id
      row := row ++ (if first then "" else ",") ++ s!"[{id},{x},{s'.log.length}]"
      first := false
    stdout.putStrLn (row ++ "]]")
    i := i + 1
