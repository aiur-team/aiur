// Policy shared by GitHub Actions recovery and local runner reports.

fn retry_allowed(requested: u32, limit: u32) -> bool {
    requested < limit
}

fn suspected_flake(before: &[String], after: &[String]) -> bool {
    // Each observation carries a head, input fingerprint, run identity,
    // attempt number, and verdict.
    match (before, after) {
        (
            [head, inputs, run, attempt, failure],
            [next_head, next_inputs, next_run, next_attempt, pass],
        ) => {
            !head.is_empty()
                && !inputs.is_empty()
                && !run.is_empty()
                && head == next_head
                && inputs == next_inputs
                && run == next_run
                && failure == "failure"
                && pass == "success"
                && next_attempt.parse::<u32>().is_ok_and(|n| n > 1)
                && attempt
                    .parse::<u32>()
                    .ok()
                    .filter(|n| *n > 0)
                    .and_then(|n| n.checked_add(1))
                    == next_attempt.parse::<u32>().ok().filter(|n| *n > 1)
        }
        _ => false,
    }
}

fn repair_verified(required: usize, attempts: &[String]) -> bool {
    if required == 0 || attempts.len() % 5 != 0 || attempts.len() / 5 < required {
        return false;
    }

    let mut attempts = attempts.rchunks_exact(5);
    let last = attempts.next().unwrap();
    let [head, inputs, run, attempt, verdict] = last else {
        return false;
    };
    let Some(number) = attempt.parse::<u32>().ok().filter(|n| *n > 0) else {
        return false;
    };

    verdict == "success"
        && !head.is_empty()
        && !inputs.is_empty()
        && !run.is_empty()
        && attempts
            .take(required - 1)
            .enumerate()
            .all(|(offset, row)| {
                row[0] == *head
                    && row[1] == *inputs
                    && row[2] == *run
                    && number
                        .checked_sub(offset as u32 + 1)
                        .is_some_and(|n| n > 0 && row[3].parse::<u32>() == Ok(n))
                    && row[4] == "success"
            })
}

fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let allowed = match args.as_slice() {
        [mode, used, limit] if mode == "retry" => match (used.parse(), limit.parse()) {
            (Ok(used), Ok(limit)) => retry_allowed(used, limit),
            _ => false,
        },
        [mode, rows @ ..] if mode == "suspected" && rows.len() == 10 => {
            suspected_flake(&rows[..5], &rows[5..])
        }
        [mode, required, rows @ ..] if mode == "repair" => required
            .parse()
            .is_ok_and(|required| repair_verified(required, rows)),
        _ => false,
    };
    std::process::exit(if allowed { 0 } else { 1 });
}
