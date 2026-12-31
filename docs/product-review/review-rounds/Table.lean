import Review
open Review

def histories : Nat → List (List Evidence)
  | 0 => [[]]
  | n + 1 =>
    (histories n).flatMap fun history =>
      [Evidence.settled, .missing, .disputed, .uncertain].map (· :: history)

def code : Evidence → Char
  | .settled => 's'
  | .missing => 'm'
  | .disputed => 'd'
  | .uncertain => 'u'

def output : Result → String
  | .held => "held"
  | .human => "human"
  | .ready => "ready"

-- Every vector up to five histories deep. With no history the current change is necessarily fresh.
def main : IO Unit := do
  let bits := [false,true]
  for n in List.range 6 do
    for xs in histories n do
      for v in bits do
        for p in bits do
          for h in bits do
            for c in bits do
              if n != 0 || (h && c) then
                let row := verdict ⟨v,p,h,c⟩ xs
                let flags := String.ofList ([v,p,h,c].map (fun b => if b then '1' else '0'))
                IO.println s!"{String.ofList (xs.map code)},{flags},{output row}"
