// Research fixture. One ticket, two pause revisions, one user authorized to resume.
let current = 4
let paused = true
let accepted = 0

export function pauseAgain() {
  if (current === 4) {
    current = 5
    paused = true
  }
}

export function resume(expected: 4 | 5) {
  if (expected !== current) return
  accepted = expected
  paused = false
}

export function onlyCurrentResume() {
  return paused || accepted === current
}
