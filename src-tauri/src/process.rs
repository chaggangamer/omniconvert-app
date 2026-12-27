use std::ffi::OsStr;
use std::io::{self, BufRead, BufReader, Read};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender};
use std::thread;
use std::time::{Duration, Instant};

pub(crate) const DEADLINE_ERROR: &str = "The engine did not respond before the time limit.";
const MAX_LINE: usize = 16 * 1024 * 1024;

#[derive(Clone, Copy, PartialEq)]
pub enum Stream {
    Stdout,
    Stderr,
}

pub fn run(
    command: &mut Command,
    cancelled: &AtomicBool,
    timeout: Option<Duration>,
    mut on_line: impl FnMut(Stream, &str),
) -> Result<ExitStatus, String> {
    let start = Instant::now();
    check_deadline(cancelled, timeout, start)?;
    configure(command);
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Could not start engine: {error}"))?;

    let group = match ProcessGroup::attach(&child) {
        Ok(group) => Some(group),
        Err(_) if matches!(child.try_wait(), Ok(Some(_))) => None,
        Err(error) => {
            let message = format!("Could not supervise engine: {error}");
            return Err(match stop_child(&mut child) {
                Ok(()) => message,
                Err(cleanup) => format!("{message}. Could not stop engine: {cleanup}"),
            });
        }
    };

    let (sender, events) = mpsc::sync_channel(8);
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let stdout_reader = read_lines(stdout, Stream::Stdout, sender.clone());
    let stderr_reader = read_lines(stderr, Stream::Stderr, sender);
    let result = loop {
        drain(&events, &mut on_line);
        if let Err(error) = check_deadline(cancelled, timeout, start) {
            break Err(error);
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => thread::sleep(Duration::from_millis(30)),
            Err(error) => break Err(format!("Could not wait for engine: {error}")),
        }
    };

    drop(group);
    if let Err(error) = result {
        if let Err(cleanup) = stop_child(&mut child) {
            return Err(format!("{error}. Could not stop engine: {cleanup}"));
        }
        return Err(error);
    }

    while !stdout_reader.is_finished() || !stderr_reader.is_finished() {
        check_deadline(cancelled, timeout, start)?;
        let remaining = timeout.map_or(Duration::from_millis(20), |limit| {
            limit
                .saturating_sub(start.elapsed())
                .min(Duration::from_millis(20))
        });
        if let Ok((stream, line)) = events.recv_timeout(remaining) {
            on_line(stream, &line);
        }
    }
    drain(&events, &mut on_line);
    let stdout = stdout_reader
        .join()
        .map_err(|_| "Could not join engine stdout reader.")?;
    let stderr = stderr_reader
        .join()
        .map_err(|_| "Could not join engine stderr reader.")?;
    stdout?;
    stderr?;
    check_deadline(cancelled, timeout, start)?;
    result
}

fn check_deadline(
    cancelled: &AtomicBool,
    timeout: Option<Duration>,
    start: Instant,
) -> Result<(), String> {
    if cancelled.load(Ordering::Acquire) {
        return Err("Cancelled".into());
    }
    if timeout.is_some_and(|limit| start.elapsed() >= limit) {
        return Err(DEADLINE_ERROR.into());
    }
    Ok(())
}

fn stop_child(child: &mut Child) -> io::Result<()> {
    if child.try_wait()?.is_none() {
        match child.kill() {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::InvalidInput => {}
            Err(error) => return Err(error),
        }
        child.wait()?;
    }
    Ok(())
}

fn drain(events: &Receiver<(Stream, String)>, on_line: &mut impl FnMut(Stream, &str)) {
    for (stream, line) in events.try_iter().take(128) {
        on_line(stream, &line);
    }
}

fn read_lines(
    reader: impl Read + Send + 'static,
    stream: Stream,
    sender: SyncSender<(Stream, String)>,
) -> thread::JoinHandle<Result<(), String>> {
    thread::spawn(move || {
        let mut reader = BufReader::new(reader);
        loop {
            let mut bytes = Vec::new();
            match (&mut reader)
                .take(MAX_LINE as u64)
                .read_until(b'\n', &mut bytes)
            {
                Ok(0) => return Ok(()),
                Err(error) => return Err(format!("Could not read engine output: {error}")),
                Ok(_) => {
                    let line = String::from_utf8_lossy(&bytes).trim_end().to_owned();
                    if sender.send((stream, line)).is_err() {
                        return Ok(());
                    }
                }
            }
        }
    })
}

pub fn clean_environment(command: &mut Command, binary: &OsStr) {
    // Prevent inherited engine and Python hooks from changing the converter's behavior.
    for (key, _) in std::env::vars_os() {
        let key_text = key.to_string_lossy().to_ascii_uppercase();
        if [
            "PYTHON",
            "YTDLP",
            "YT_DLP",
            "MAGICK",
            "DENODIR",
            "DENO_DIR",
            "FFREPORT",
            "LD_PRELOAD",
            "DYLD_",
            "GS_OPTIONS",
            "CALIBRE",
            "UNO_",
            "URE_",
        ]
        .iter()
        .any(|prefix| key_text.starts_with(prefix))
        {
            command.env_remove(key);
        }
    }
    // Child tools use their explicit absolute paths. Keep the executable directory and
    // system directories available for delegates and runtime DLLs.
    let mut paths = std::path::Path::new(binary)
        .parent()
        .map(std::path::Path::to_path_buf)
        .into_iter()
        .collect::<Vec<_>>();
    #[cfg(windows)]
    if let Some(root) = std::env::var_os("SystemRoot") {
        let root = std::path::PathBuf::from(root);
        paths.push(root.join("System32"));
        paths.push(root);
    }
    #[cfg(unix)]
    paths.extend(["/usr/bin", "/bin"].map(std::path::PathBuf::from));
    if let Ok(path) = std::env::join_paths(paths) {
        command.env("PATH", path);
    }
    command.env("LC_ALL", "C");
}

#[cfg(unix)]
fn configure(command: &mut Command) {
    use std::os::unix::process::CommandExt;
    command.process_group(0);
}

#[cfg(unix)]
struct ProcessGroup(u32);

#[cfg(unix)]
impl ProcessGroup {
    fn attach(child: &Child) -> io::Result<Self> {
        Ok(Self(child.id()))
    }
}

#[cfg(unix)]
impl Drop for ProcessGroup {
    fn drop(&mut self) {
        // The child is the leader of the process group created above.
        unsafe { libc::kill(-(self.0 as libc::pid_t), libc::SIGKILL) };
    }
}

#[cfg(windows)]
fn configure(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;
    command.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(windows)]
struct ProcessGroup(windows_sys::Win32::Foundation::HANDLE);

#[cfg(windows)]
impl ProcessGroup {
    fn attach(child: &Child) -> io::Result<Self> {
        use std::mem::{size_of, zeroed};
        use std::os::windows::io::AsRawHandle;
        use std::ptr::{null, null_mut};
        use windows_sys::Win32::System::JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        };

        // Win32 owns the process association. The job handle stays live until Drop.
        unsafe {
            let handle = CreateJobObjectW(null(), null());
            if handle == null_mut() {
                return Err(io::Error::last_os_error());
            }
            let group = Self(handle);
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(
                group.0,
                JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            ) == 0
                || AssignProcessToJobObject(group.0, child.as_raw_handle()) == 0
            {
                return Err(io::Error::last_os_error());
            }
            Ok(group)
        }
    }
}

#[cfg(windows)]
impl Drop for ProcessGroup {
    fn drop(&mut self) {
        unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reader_failure_is_reported() {
        struct BrokenPipe;
        impl Read for BrokenPipe {
            fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
                Err(io::Error::other("broken fixture"))
            }
        }
        let (tx, _) = mpsc::sync_channel(1);
        let error = read_lines(BrokenPipe, Stream::Stderr, tx)
            .join()
            .unwrap()
            .unwrap_err();
        assert!(error.contains("broken fixture"));
    }

    #[cfg(unix)]
    #[test]
    fn deadline_covers_pipe_draining() {
        let mut spawned = false;
        let result = run(
            &mut crate::test_child::command("escape-pipes"),
            &AtomicBool::new(false),
            Some(Duration::from_secs(1)),
            |stream, line| spawned |= stream == Stream::Stdout && line == "child-spawned",
        );
        assert!(spawned, "the descendant did not inherit the output pipes");
        assert_eq!(result.unwrap_err(), DEADLINE_ERROR);
    }

    #[test]
    fn cancellation_stops_a_live_process() {
        let cancelled = AtomicBool::new(false);
        let result = run(
            &mut crate::test_child::command("wait"),
            &cancelled,
            Some(Duration::from_secs(10)),
            |stream, line| {
                if stream == Stream::Stdout && line == "child-ready" {
                    cancelled.store(true, Ordering::Release);
                }
            },
        );
        assert_eq!(result.unwrap_err(), "Cancelled");
    }
}
