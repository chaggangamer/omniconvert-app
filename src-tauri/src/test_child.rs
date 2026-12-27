use std::io::{self, Write};
use std::process::Command;
use std::thread;
use std::time::Duration;

const CHILD_MODE: &str = "OMNICONVERT_TEST_CHILD";

pub fn command(mode: &str) -> Command {
    let mut child = Command::new(std::env::current_exe().unwrap());
    child
        .args([
            "--exact",
            "test_child::child_entry",
            "--ignored",
            "--nocapture",
        ])
        .env(CHILD_MODE, mode);
    child
}

#[test]
#[ignore = "subprocess fixture"]
fn child_entry() {
    match std::env::var(CHILD_MODE).as_deref() {
        Ok("version") => println!("\nffmpeg version 7.1"),
        Ok("unknown-version") => println!("\nunknown"),
        Ok("fail") => {
            eprintln!("broken");
            std::process::exit(7);
        }
        Ok("wait") => wait("child-ready", Duration::from_secs(30)),
        Ok("installer") => wait("Downloading 25%", Duration::from_secs(30)),
        #[cfg(unix)]
        Ok("escape-pipes") => {
            use std::os::unix::process::CommandExt;
            let _child = command("hold-pipes").process_group(0).spawn().unwrap();
            println!("\nchild-spawned");
            io::stdout().flush().unwrap();
        }
        #[cfg(unix)]
        Ok("hold-pipes") => thread::sleep(Duration::from_secs(2)),
        _ => {}
    }
}

fn wait(message: &str, duration: Duration) {
    println!("\n{message}");
    io::stdout().flush().unwrap();
    thread::sleep(duration);
}
