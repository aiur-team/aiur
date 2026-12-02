// VoiceConverse native helper. The `voice_converse_native` Mix compiler builds this file into
// priv/voice-converse-native; callers reach it through `VoiceConverse.Native.run/1`.
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        ["ping"] => {
            println!("pong");
            ExitCode::SUCCESS
        }
        _ => {
            eprintln!("usage: voice-converse-native ping");
            ExitCode::from(2)
        }
    }
}
