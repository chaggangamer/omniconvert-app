#[cfg(windows)]
use super::local_absolute;
use super::{engine, status, DependencyStatus};
#[cfg(windows)]
use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[cfg(windows)]
pub(super) fn winget() -> Option<PathBuf> {
    let base = PathBuf::from(env::var_os("LOCALAPPDATA")?);
    let alias = base.join("Microsoft/WindowsApps/winget.exe");
    (local_absolute(&alias) && alias.is_file()).then_some(alias)
}

#[cfg(not(windows))]
pub(super) fn winget() -> Option<PathBuf> {
    None
}

static INSTALL: Mutex<Option<Arc<ActiveInstall>>> = Mutex::new(None);

struct ActiveInstall {
    id: &'static str,
    cancelled: AtomicBool,
    progress: Mutex<String>,
}

struct InstallGuard(Arc<ActiveInstall>);

impl Drop for InstallGuard {
    fn drop(&mut self) {
        *INSTALL.lock().expect("installation state") = None;
    }
}

fn begin_install(id: &'static str) -> Result<InstallGuard, String> {
    let mut current = INSTALL.lock().expect("installation state");
    if current.is_some() {
        return Err("Another engine is installing.".into());
    }
    let active = Arc::new(ActiveInstall {
        id,
        cancelled: AtomicBool::new(false),
        progress: Mutex::new("Checking the local installation…".into()),
    });
    *current = Some(Arc::clone(&active));
    Ok(InstallGuard(active))
}

pub fn install_progress(id: &str) -> Option<String> {
    let current = INSTALL.lock().expect("installation state");
    let active = current.as_ref().filter(|active| active.id == id)?;
    let message = active
        .progress
        .lock()
        .expect("installation progress")
        .clone();
    Some(message)
}

pub fn cancel_install(id: &str) -> Result<(), String> {
    let current = INSTALL.lock().expect("installation state");
    let active = current
        .as_ref()
        .filter(|active| active.id == id)
        .ok_or("This engine is no longer installing.")?;
    active.cancelled.store(true, Ordering::Release);
    Ok(())
}

fn run_installer(
    command: &mut Command,
    active: &ActiveInstall,
    limit: Duration,
) -> Result<(std::process::ExitStatus, String), String> {
    let mut detail = String::new();
    let status = crate::process::run(command, &active.cancelled, Some(limit), |_, line| {
        if let Some(update) = line.rsplit('\r').find(|part| !part.trim().is_empty()) {
            let update: String = update
                .chars()
                .filter(|c| !c.is_control())
                .take(300)
                .collect();
            if !update.trim().is_empty() {
                detail.clone_from(&update);
                *active.progress.lock().expect("installation progress") = update;
            }
        }
    })?;
    Ok((status, detail))
}

pub fn install(id: &str, managed: &Path) -> Result<DependencyStatus, String> {
    let engine = engine(id)?;
    let winget =
        winget().ok_or("Verified installation requires the Windows App Installer (WinGet).")?;
    let install = begin_install(engine.id)?;
    if let present @ DependencyStatus {
        installed: true, ..
    } = status(engine, managed, true)
    {
        return Ok(present);
    }

    // WinGet verifies the installer against the package manifest.
    let mut command = Command::new(winget);
    command.args([
        "install",
        "--id",
        engine.package,
        "--exact",
        "--source",
        "winget",
        "--architecture",
        "x64",
        "--accept-package-agreements",
        "--accept-source-agreements",
        "--disable-interactivity",
    ]);
    *install.0.progress.lock().expect("installation progress") = "Starting WinGet…".into();
    let result = run_installer(&mut command, &install.0, Duration::from_secs(30 * 60));
    *install.0.progress.lock().expect("installation progress") =
        "Checking the installed engine…".into();
    let mut installed = status(engine, managed, true);
    if install.0.cancelled.load(Ordering::Acquire) {
        if installed.installed {
            installed.detail = format!(
                "Installation cancelled. Detected after cancellation: {}",
                installed.detail
            );
            return Ok(installed);
        }
        return Err(format!(
            "Installation cancelled. {} was not detected.",
            engine.label
        ));
    }
    if installed.installed {
        return Ok(installed);
    }
    let (exit, detail) =
        result.map_err(|error| format!("WinGet could not install {}: {error}", engine.label))?;
    if exit.success() {
        return Err(format!("WinGet installed {}, but OmniConvert could not verify it. Restart OmniConvert and check Diagnostics.", engine.label));
    }
    let code = exit
        .code()
        .map(|code| format!("0x{:08X}", code as u32))
        .unwrap_or_else(|| exit.to_string());
    Err(format!(
        "WinGet could not install {} ({code}). {detail}",
        engine.label
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_child;
    use std::{thread, time::Instant};

    #[test]
    fn installer_reports_progress_and_cancels() {
        let running = begin_install("ffmpeg").unwrap();
        thread::scope(|scope| {
            let worker = scope.spawn(|| {
                run_installer(
                    &mut test_child::command("installer"),
                    &running.0,
                    Duration::from_secs(10),
                )
            });
            let deadline = Instant::now() + Duration::from_secs(5);
            while install_progress("ffmpeg").as_deref() != Some("Downloading 25%") {
                assert!(
                    Instant::now() < deadline,
                    "installer did not report progress"
                );
                thread::sleep(Duration::from_millis(10));
            }
            cancel_install("ffmpeg").unwrap();
            assert_eq!(worker.join().unwrap().unwrap_err(), "Cancelled");
        });
    }
}
