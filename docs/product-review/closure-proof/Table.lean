import Promises
open Promises

/-- Only values reachable from these fixtures are treated as observations. -/
def observed (raw : Result) (target := 0) (revision := 1) (build := 0) (changes := 0)
    (audience := 0) (enabled := true) : Option Claim :=
  some ⟨raw, some ⟨target, revision, build, changes, audience, enabled⟩⟩

def letters := "YRBCPOIDFULNAKEMSWXZJQVG".toList

def input : Char → Option Claim
  | 'Y' | 'Q' => observed .yes
  | 'R' => observed .yes (revision := 2)
  | 'B' => observed .yes (build := 1)
  | 'C' => observed .yes (changes := 1)
  | 'P' => observed .yes (target := 1)
  | 'O' => observed .yes (audience := 1)
  | 'I' => observed .no (audience := 1) (enabled := false)
  | 'D' => observed .no (enabled := false)
  | 'F' => observed .no
  | 'U' => observed .unknown (revision := 2)
  | 'L' | 'A' | 'K' => some ⟨.yes, none⟩
  | 'N' | 'E' => some ⟨.no, none⟩
  | 'W' | 'X' => none
  | _ => some ⟨.unknown, none⟩

def casesOf (alphabet : List Char) : Nat → List (List Char)
  | 0 => [[]]
  | n + 1 => (casesOf alphabet n).flatMap fun xs => alphabet.map (· :: xs)

def symbol : Result → Char
  | .yes => 'y'
  | .no => 'n'
  | .unknown => '?'

def column : After → String
  | .holds => "holds"
  | .ended => "ended"
  | .unknown => "unknown"
  | .regressed => "regressed"

def entry (cs : List Char) : IO Unit := do
  let xs := cs.filterMap input
  let flags := xs.map fun x => symbol (decision xs x)
  IO.println s!"C,{String.ofList cs},{symbol (evaluate true xs)},{String.ofList flags}"

def main : IO Unit := do
  for n in List.range 4 do
    for cs in casesOf letters n do entry cs
  for cs in casesOf "YRCPIDFUSL".toList 4 do entry cs
  let cases : List (String × Update) := [("Y", .running), ("F", .failed), ("D", .disabled),
    ("M", .missing), ("W", .retired)]
  for r in [1,2] do
    for t in [10,20] do
      for v in [0,1,2,3] do
        for n in [1,10,15,20,21,172800020] do
          for (label, action) in cases do
            IO.println s!"T,{label},{r},{t},{v},{n},{column (recheck r t v n action)}"
