use serde::Serialize;
use std::env;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

mod install;
use install::winget;
pub use install::{cancel_install, install, install_progress};

struct Engine {
    id: &'static str,
    label: &'static str,
    names: &'static [&'static str],
    probe: &'static [&'static str],
    package: &'static str,
}

const YTDLP_PROBE: &[&str] = &["--ignore-config", "--no-plugin-dirs", "--version"];
const EJS_PROBE: &[&str] = &[
    "--ignore-config",
    "--no-plugin-dirs",
    "--no-remote-components",
    "--no-js-runtimes",
    "--no-update",
    "--verbose",
    "--list-impersonate-targets",
];

const ENGINES: &[Engine] = &[
    Engine {
        id: "ffmpeg",
        label: "FFmpeg",
        names: &["ffmpeg"],
        probe: &["-version"],
        package: "Gyan.FFmpeg",
    },
    Engine {
        id: "ffprobe",
        label: "FFprobe",
        names: &["ffprobe"],
        probe: &["-version"],
        package: "Gyan.FFmpeg",
    },
    Engine {
        id: "imagemagick",
        label: "ImageMagick",
        names: &["magick"],
        probe: &["-version"],
        package: "ImageMagick.ImageMagick",
    },
    Engine {
        id: "libreoffice",
        label: "LibreOffice",
        names: &["soffice", "libreoffice"],
        probe: &["--version"],
        package: "TheDocumentFoundation.LibreOffice",
    },
    Engine {
        id: "qpdf",
        label: "QPDF",
        names: &["qpdf"],
        probe: &["--version"],
        package: "QPDF.QPDF",
    },
    Engine {
        id: "7zip",
        label: "7-Zip",
        names: &["7z", "7zz"],
        probe: &["i"],
        package: "7zip.7zip",
    },
    Engine {
        id: "calibre",
        label: "Calibre",
        names: &["ebook-convert"],
        probe: &["--version"],
        package: "calibre.calibre",
    },
    Engine {
        id: "yt-dlp",
        label: "yt-dlp",
        names: &["yt-dlp"],
        probe: YTDLP_PROBE,
        package: "yt-dlp.yt-dlp",
    },
    Engine {
        id: "deno",
        label: "Deno",
        names: &["deno"],
        probe: &["--version"],
        package: "DenoLand.Deno",
    },
    Engine {
        id: "yt-dlp-ejs",
        label: "yt-dlp-ejs",
        names: &["yt-dlp"],
        probe: EJS_PROBE,
        package: "yt-dlp.yt-dlp",
    },
];

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DependencyStatus {
    pub id: &'static str,
    pub label: &'static str,
    pub installed: bool,
    pub path: Option<PathBuf>,
    pub installable: bool,
    pub detail: String,
    pub probe: ProbeResult,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "status", content = "detail", rename_all = "kebab-case")]
pub enum ProbeResult {
    Missing,
    Found(String),
    ProbeFailed(String),
    TimedOut,
    Rejected(String),
}

impl ProbeResult {
    fn detail(&self, engine: &Engine) -> String {
        match self {
            Self::Missing => unavailable(engine),
            Self::Found(version) => version.clone(),
            Self::ProbeFailed(error) => format!("{} could not be checked: {error}", engine.label),
            Self::TimedOut => format!(
                "{} did not report its version before the deadline.",
                engine.label
            ),
            Self::Rejected(error) => format!("{} was rejected: {error}", engine.label),
        }
    }
}

pub fn detect_all(managed: &Path) -> Vec<DependencyStatus> {
    let installer = winget().is_some();
    ENGINES
        .iter()
        .map(|engine| status(engine, managed, installer))
        .collect()
}

pub fn resolve(id: &str, managed: &Path) -> Result<PathBuf, String> {
    let engine = engine(id)?;
    let (path, result) = find(engine, managed);
    if matches!(result, ProbeResult::Found(_)) {
        return path.ok_or_else(|| "The detected engine has no path.".into());
    }
    Err(result.detail(engine))
}

fn engine(id: &str) -> Result<&'static Engine, String> {
    ENGINES
        .iter()
        .find(|engine| engine.id == id)
        .ok_or_else(|| "Unsupported dependency.".into())
}

fn status(engine: &Engine, managed: &Path, installer: bool) -> DependencyStatus {
    let (path, probe) = find(engine, managed);
    DependencyStatus {
        id: engine.id,
        label: engine.label,
        installed: matches!(probe, ProbeResult::Found(_)),
        path,
        installable: installer,
        detail: probe.detail(engine),
        probe,
    }
}

fn unavailable(engine: &Engine) -> String {
    match engine.id {
        "deno" => "Deno 2.3 or newer is required. Install it in Dependencies or add a compatible installation to PATH.".into(),
        "yt-dlp-ejs" => "Local EJS scripts were not found. Install the current official yt-dlp release with bundled EJS.".into(),
        _ => format!(
            "{} was not found. Install it with: winget install --id {} -e  (or use the app's Dependencies page).",
            engine.label, engine.package
        ),
    }
}

fn find(engine: &Engine, managed: &Path) -> (Option<PathBuf>, ProbeResult) {
    let mut seen = std::collections::HashSet::new();
    let blocked = blocked_locations();
    let mut problem = (None, ProbeResult::Missing);
    for candidate in candidates(engine, managed) {
        let path = match dunce::canonicalize(&candidate) {
            Ok(path) => path,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => {
                if matches!(problem.1, ProbeResult::Missing) {
                    problem = (Some(candidate), ProbeResult::ProbeFailed(error.to_string()));
                }
                continue;
            }
        };
        if !seen.insert(path.clone()) {
            continue;
        }
        let result = if !local_absolute(&path)
            || !path.is_file()
            || blocked.iter().any(|dir| path.starts_with(dir))
        {
            ProbeResult::Rejected(
                "The executable is outside approved locations or is not a regular file.".into(),
            )
        } else {
            let mut command = Command::new(&path);
            if let Some(parent) = path.parent() {
                command.current_dir(parent);
            }
            crate::process::clean_environment(&mut command, path.as_os_str());
            command.args(engine.probe);
            probe(&mut command, engine.id, Duration::from_secs(8))
        };
        if matches!(result, ProbeResult::Found(_)) {
            return (Some(path), result);
        }
        if matches!(problem.1, ProbeResult::Missing) {
            problem = (Some(path), result);
        }
    }
    problem
}

fn candidates(engine: &Engine, managed: &Path) -> Vec<PathBuf> {
    let mut directories = platform_dirs(engine);
    // The app's dependency directory can contain binaries placed there by the local user.
    if local_absolute(managed) {
        directories.push(managed.to_path_buf());
        directories.push(managed.join(engine.package));
    }
    directories.extend(path_dirs());
    directories
        .into_iter()
        .filter(|dir| local_absolute(dir))
        .flat_map(|dir| {
            let mut paths = Vec::new();
            for name in engine.names {
                if cfg!(windows) {
                    if *name == "soffice" {
                        paths.push(dir.join("soffice.com"));
                    }
                    paths.push(dir.join(format!("{name}.exe")));
                } else {
                    paths.push(dir.join(name));
                }
            }
            paths
        })
        .collect()
}

fn path_dirs() -> Vec<PathBuf> {
    let cwd = env::current_dir()
        .ok()
        .and_then(|dir| dunce::canonicalize(dir).ok());
    env::var_os("PATH")
        .into_iter()
        .flat_map(|value| env::split_paths(&value).collect::<Vec<_>>())
        .filter(|dir| local_absolute(dir))
        .filter_map(|dir| dunce::canonicalize(dir).ok())
        .filter(|dir| local_absolute(dir) && cwd.as_ref() != Some(dir))
        .collect()
}

fn blocked_locations() -> Vec<PathBuf> {
    std::iter::once(env::temp_dir())
        .chain(
            env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
                .map(|home| PathBuf::from(home).join("Downloads")),
        )
        .filter_map(|dir| dunce::canonicalize(dir).ok())
        .collect()
}

#[cfg(windows)]
fn local_absolute(path: &Path) -> bool {
    use std::path::{Component, Prefix};
    path.is_absolute()
        && matches!(
            path.components().next(),
            Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
        )
}

#[cfg(not(windows))]
fn local_absolute(path: &Path) -> bool {
    path.is_absolute()
}

#[cfg(windows)]
fn platform_dirs(engine: &Engine) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    for programs in ["ProgramW6432", "ProgramFiles"]
        .into_iter()
        .filter_map(|key| env::var_os(key).map(PathBuf::from))
        .filter(|path| local_absolute(path))
    {
        let directory = match engine.id {
            "libreoffice" => Some("LibreOffice/program"),
            "7zip" => Some("7-Zip"),
            "calibre" => Some("Calibre2"),
            "qpdf" => Some("qpdf/bin"),
            _ => None,
        };
        dirs.extend(directory.map(|dir| programs.join(dir)));
        dirs.extend(
            matching_dirs(
                &programs,
                match engine.id {
                    "imagemagick" => &["ImageMagick-"][..],
                    "qpdf" => &["qpdf-", "qpdf "][..],
                    _ => &[][..],
                },
            )
            .into_iter()
            .flat_map(|dir| [dir.join("bin"), dir]),
        );
        dirs.extend(portable_dirs(&programs.join("WinGet"), engine.package));
    }
    if let Some(local) = env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .filter(|dir| local_absolute(dir))
    {
        dirs.extend(portable_dirs(
            &local.join("Microsoft/WinGet"),
            engine.package,
        ));
        // Per-user installers (MSI per-user, NSIS default) land here, outside PATH.
        dirs.extend(
            matching_dirs(
                &local.join("Programs"),
                match engine.id {
                    "imagemagick" => &["ImageMagick-"][..],
                    "qpdf" => &["qpdf-", "qpdf "][..],
                    _ => &[][..],
                },
            )
            .into_iter()
            .flat_map(|dir| [dir.join("bin"), dir]),
        );
        if engine.id == "qpdf" {
            dirs.push(local.join(r"Programs\qpdf\bin"));
        }
    }
    dirs
}

#[cfg(windows)]
fn portable_dirs(root: &Path, package: &str) -> Vec<PathBuf> {
    let prefix = format!("{package}_");
    let mut dirs = vec![root.join("Links")];
    for package_dir in matching_dirs(&root.join("Packages"), &[&prefix]) {
        dirs.extend(
            matching_dirs(&package_dir, &["ffmpeg-", "qpdf-"])
                .into_iter()
                .map(|child| child.join("bin")),
        );
        dirs.extend([package_dir.join("bin"), package_dir]);
    }
    dirs
}

#[cfg(windows)]
fn matching_dirs(root: &Path, prefixes: &[&str]) -> Vec<PathBuf> {
    if prefixes.is_empty() {
        return Vec::new();
    }
    let mut dirs: Vec<_> = root
        .read_dir()
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_ok_and(|ty| ty.is_dir()))
        .filter(|entry| {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            prefixes
                .iter()
                .any(|prefix| name.starts_with(&prefix.to_ascii_lowercase()))
        })
        .map(|entry| entry.path())
        .collect();
    dirs.sort_unstable_by(|left, right| right.cmp(left));
    dirs
}

#[cfg(not(windows))]
fn platform_dirs(engine: &Engine) -> Vec<PathBuf> {
    let mut dirs = vec![PathBuf::from("/usr/bin"), PathBuf::from("/usr/local/bin")];
    match engine.id {
        "calibre" => dirs.push(PathBuf::from("/opt/calibre")),
        "deno" => {
            dirs.extend(env::var_os("HOME").map(|home| PathBuf::from(home).join(".deno/bin")))
        }
        _ => {}
    }
    dirs
}

fn probe(command: &mut Command, id: &str, timeout: Duration) -> ProbeResult {
    let mut output = String::new();
    let result = crate::process::run(
        command,
        &AtomicBool::new(false),
        Some(timeout),
        |_, line| {
            if line.len() < 131_072 - output.len() {
                output.push_str(line);
                output.push('\n');
            }
        },
    );
    match result {
        Ok(status) if status.success() => match identify(id, &output) {
            Some(version) => ProbeResult::Found(version),
            None => ProbeResult::Rejected("Unrecognized version or unsupported build.".into()),
        },
        Ok(status) => {
            let excerpt: String = output.trim().chars().take(300).collect();
            ProbeResult::ProbeFailed(format!("{status}. {excerpt}"))
        }
        Err(error) if error == crate::process::DEADLINE_ERROR => ProbeResult::TimedOut,
        Err(error) => ProbeResult::ProbeFailed(error),
    }
}

fn identify(id: &str, output: &str) -> Option<String> {
    for line in output.lines().map(str::trim) {
        let lower = line.to_ascii_lowercase();
        let identified = match id {
            "ffmpeg" => lower.starts_with("ffmpeg version "),
            "ffprobe" => lower.starts_with("ffprobe version "),
            "imagemagick" => lower.starts_with("version: imagemagick 7."),
            "libreoffice" => lower.starts_with("libreoffice "),
            "qpdf" => lower.starts_with("qpdf version "),
            "7zip" => lower.starts_with("7-zip "),
            "calibre" => {
                lower.starts_with("ebook-convert (calibre ")
                    || lower.starts_with("ebook-convert.exe (calibre ")
            }
            "deno" => lower
                .strip_prefix("deno ")
                .and_then(|value| value.split_whitespace().next())
                .and_then(major_minor)
                .is_some_and(|version| version >= (2, 3)),
            "yt-dlp" => is_yt_dlp_version(line),
            "yt-dlp-ejs" => {
                if let Some(libraries) = lower.strip_prefix("[debug] optional libraries: ") {
                    let libraries = libraries.replace('_', "-");
                    if let Some(ejs) = libraries
                        .split(',')
                        .map(str::trim)
                        .find(|library| library.starts_with("yt-dlp-ejs-"))
                    {
                        return Some(format!("Local challenge scripts detected ({ejs})."));
                    }
                }
                false
            }
            _ => false,
        };
        if identified {
            return Some(line.chars().take(200).collect());
        }
    }
    None
}

fn major_minor(version: &str) -> Option<(u16, u16)> {
    let mut parts = version.split('.');
    Some((parts.next()?.parse().ok()?, parts.next()?.parse().ok()?))
}

fn is_yt_dlp_version(line: &str) -> bool {
    let mut parts = line.split('.');
    matches!(
        parts.next().and_then(|year| year.parse::<u16>().ok()),
        Some(2021..=2100)
    ) && matches!(
        parts.next().and_then(|month| month.parse::<u8>().ok()),
        Some(1..=12)
    ) && matches!(
        parts.next().and_then(|day| day.parse::<u8>().ok()),
        Some(1..=31)
    ) && parts.all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::test_child;

    #[test]
    fn dependency_probe_preserves_the_reason() {
        let run = |mode, duration| probe(&mut test_child::command(mode), "ffmpeg", duration);
        let limit = Duration::from_secs(10);
        assert!(matches!(run("version", limit), ProbeResult::Found(_)));
        assert!(matches!(
            run("unknown-version", limit),
            ProbeResult::Rejected(_)
        ));
        assert!(
            matches!(run("fail", limit), ProbeResult::ProbeFailed(reason) if reason.contains("broken"))
        );
        assert!(matches!(
            run("wait", Duration::from_millis(150)),
            ProbeResult::TimedOut
        ));
    }

    #[test]
    fn validates_engine_banners_and_versions() {
        assert!(identify("ffmpeg", "ffmpeg version 8.0").is_some());
        assert!(identify("ffprobe", "ffmpeg version 8.0").is_none());
        assert!(identify("imagemagick", "Version: ImageMagick 7.1.2-8 Q16").is_some());
        assert!(identify("imagemagick", "Version: ImageMagick 6.9.12").is_none());
        assert!(identify("deno", "deno 2.3.0 (stable, release)").is_some());
        assert!(identify("deno", "deno 2.2.12 (stable, release)").is_none());
        assert!(identify("yt-dlp", "2026.07.04\n").is_some());
        assert!(identify("yt-dlp", "2026.07.92\n").is_none());
    }

    #[test]
    fn accepts_calibre_version_banners_with_and_without_exe_suffix() {
        for banner in [
            "ebook-convert.exe (calibre 9.19.0)",
            "ebook-convert (calibre 9.19.0)",
        ] {
            assert_eq!(identify("calibre", banner).as_deref(), Some(banner));
        }
        assert!(identify("calibre", "calibre.exe (calibre 9.19.0)").is_none());
    }

    #[test]
    fn ejs_requires_local_library_in_banners() {
        assert!(identify(
            "yt-dlp-ejs",
            "[debug] Optional libraries: brotli-1.0, yt_dlp_ejs-0.5.0"
        )
        .is_some());
        assert!(identify("yt-dlp-ejs", "[debug] Optional libraries: yt-dlp-ejs-0.5.0").is_some());
        assert!(identify(
            "yt-dlp-ejs",
            "[debug] Optional libraries: none\nUse yt-dlp-ejs"
        )
        .is_none());
    }

    #[test]
    fn dependency_lookup_has_a_fixed_allowlist() {
        assert!(engine("cmd.exe").is_err());
        assert!(engine("../../ffmpeg").is_err());
        assert_eq!(
            engine("ffprobe").unwrap().package,
            engine("ffmpeg").unwrap().package
        );
        assert_eq!(
            engine("yt-dlp-ejs").unwrap().package,
            engine("yt-dlp").unwrap().package
        );
    }
}
