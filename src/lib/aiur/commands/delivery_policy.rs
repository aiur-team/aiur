use std::{env, process::ExitCode};

fn wake_action(state: &str, worker_live: bool, held: bool) -> &'static str {
    match (state, worker_live, held) {
        ("ci-wait" | "human-review", _, false) | ("in-progress", false, false) => "rework",
        ("todo" | "rework", false, false) => "refresh",
        _ => "queue",
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    match args.as_slice() {
        [state, live, held] => match (live.parse::<bool>(), held.parse::<bool>()) {
            (Ok(live), Ok(held)) => {
                println!("{}", wake_action(state, live, held));
                ExitCode::SUCCESS
            }
            _ => ExitCode::FAILURE,
        },
        _ => ExitCode::FAILURE,
    }
}
