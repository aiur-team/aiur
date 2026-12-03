// VoiceConverse native helper. The `voice_converse_native` Mix compiler builds this file into
// priv/voice-converse-native; callers reach it through `VoiceConverse.Native.run/1`.
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        ["ping"] => {
            println!("pong");
            ExitCode::SUCCESS
        }
        ["briefing", command, tail @ ..] => briefing(command, tail),
        _ => {
            eprintln!("usage: voice-converse-native ping");
            ExitCode::from(2)
        }
    }
}

fn briefing(command: &str, args: &[&str]) -> ExitCode {
    let output = match (command, args) {
        ("open", [age]) => match action(Request::Open { note_age_seconds: age.parse().ok() }) {
            Action::QueueRefresh => "refresh",
            _ => "none",
        },
        ("refresh", []) => effect(Request::Refresh),
        ("pause", []) => effect(Request::ProposePause),
        ("confirm", []) => effect(Request::ConfirmPause),
        ("queued", ["checkpoint"]) => queued_refresh_message(WorkerDelivery::Checkpoint),
        ("queued", ["paused"]) => queued_refresh_message(WorkerDelivery::Paused),
        ("queued", ["pull"]) => queued_refresh_message(WorkerDelivery::Pull),
        ("queued", ["muted"]) => "Refresh is held while the agent's Listener is muted.",
        ("queued", ["failed"]) => "The briefing refresh request failed.",
        ("queued", ["unknown"]) => "The refresh delivery outcome is unknown. Continue using the current note.",
        ("timeout", ["unknown"]) => "The agent has not sent a fresh note. Its previous note's age is unknown. Offer to ask the agent a queued question.",
        ("timeout", [age]) => {
            let Ok(age) = age.parse::<u64>() else { return ExitCode::from(2) };
            println!("The agent has not sent a fresh note. The previous note is {} minutes old. Offer a queued question or Pause and brief me.", age / 60);
            return ExitCode::SUCCESS;
        }
        _ => return ExitCode::from(2),
    };

    println!("{output}");
    ExitCode::SUCCESS
}

fn effect(request: Request) -> &'static str {
    match action(request) {
        Action::QueueRefresh =>
            "status.refresh: Update your status note now (progress.status, updated_reason: refresh), then continue your work.",
        Action::DraftPause =>
            "Ask the agent for a full briefing and pause it as soon as the briefing arrives.",
        Action::RequestFinalBriefing =>
            "Give a concise briefing with your current status, open questions, and what you would do next. Wait for the operator after the briefing. Start your reply with this exact line:",
        Action::None => "none",
    }
}

const REFRESH_AFTER_SECONDS: u64 = 5 * 60;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Request {
    Open { note_age_seconds: Option<u64> },
    Refresh,
    ProposePause,
    ConfirmPause,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Action {
    None,
    QueueRefresh,
    DraftPause,
    RequestFinalBriefing,
}

/// The host supplies `ConfirmPause` only after validating and persisting a client confirmation.
fn action(request: Request) -> Action {
    match request {
        Request::Open {
            note_age_seconds: Some(age),
        } if age > REFRESH_AFTER_SECONDS => Action::QueueRefresh,
        Request::Open { .. } => Action::None,
        Request::Refresh => Action::QueueRefresh,
        Request::ProposePause => Action::DraftPause,
        Request::ConfirmPause => Action::RequestFinalBriefing,
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum WorkerDelivery {
    Checkpoint,
    Paused,
    Pull,
}

/// Describe the wait after the host has accepted a request for delivery.
fn queued_refresh_message(delivery: WorkerDelivery) -> &'static str {
    match delivery {
        WorkerDelivery::Checkpoint => "Refresh queued for the agent's next checkpoint.",
        WorkerDelivery::Paused => "Refresh queued until the agent resumes.",
        WorkerDelivery::Pull => "Refresh queued until the agent reads its messages.",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_refreshes_only_a_note_older_than_five_minutes() {
        let open = |note_age_seconds| action(Request::Open { note_age_seconds });
        assert_eq!(open(None), Action::None);
        assert_eq!(open(Some(299)), Action::None);
        assert_eq!(open(Some(300)), Action::None);
        assert_eq!(open(Some(301)), Action::QueueRefresh);
    }

    #[test]
    fn explicit_refresh_and_pause_proposal_have_distinct_effects() {
        assert_eq!(action(Request::Refresh), Action::QueueRefresh);
        assert_eq!(action(Request::ProposePause), Action::DraftPause);
        assert_eq!(action(Request::ConfirmPause), Action::RequestFinalBriefing);
    }

    #[test]
    fn queued_refresh_describes_what_releases_it() {
        assert!(queued_refresh_message(WorkerDelivery::Checkpoint).contains("next checkpoint"));
        assert!(queued_refresh_message(WorkerDelivery::Paused).contains("resumes"));
        assert!(queued_refresh_message(WorkerDelivery::Pull).contains("reads its messages"));
    }
}
