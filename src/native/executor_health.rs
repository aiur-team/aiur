use std::env;
use std::io::{self, BufRead};

const MIN_PENDING: u64 = 10;

fn main() -> io::Result<()> {
    let args: Vec<_> = env::args().skip(1).collect();
    let args: Vec<_> = args.iter().map(String::as_str).collect();
    match args.as_slice() {
        ["wake", active, state, pending, overdue] => {
            let pending = pending.parse::<u64>().expect("numeric pending count");
            let action = match (*active, *state) {
                ("false", "stalled") if pending >= MIN_PENDING && *overdue == "true" => "open",
                ("true", "active" | "idle" | "expired" | "absent") => "resolve",
                _ => "keep",
            };
            println!("{action}");
        }
        ["supply", label_prefix] => {
            let configured_prefix = format!("{label_prefix}:");
            let mut tickets = Vec::new();
            for line in io::stdin().lock().lines() {
                let line = line?;
                if line.is_empty() {
                    break;
                }
                let mut fields = line.split('\t');
                let ticket = fields.next().and_then(|number| number.parse::<u64>().ok());
                let unlabelled = !fields.any(|label| {
                    label.starts_with("agent:") || label.starts_with(&configured_prefix)
                });
                if let (Some(ticket), true) = (ticket, unlabelled) {
                    tickets.push(ticket);
                }
            }
            tickets.sort_unstable();
            for ticket in tickets {
                println!("{ticket}");
            }
        }
        _ => std::process::exit(64),
    }
    Ok(())
}
