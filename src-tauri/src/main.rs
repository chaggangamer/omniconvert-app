#![cfg_attr(
    all(feature = "desktop", not(debug_assertions)),
    windows_subsystem = "windows"
)]

fn main() {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    #[cfg(feature = "desktop")]
    if args.is_empty() {
        if let Err(error) = omniconvert::desktop::run() {
            eprintln!("Could not start OmniConvert: {error}");
            std::process::exit(1);
        }
        return;
    }
    if let Err(error) = omniconvert::cli::run(args) {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
