use super::{add, new_step};
use crate::engine::{validate_youtube_url, Engine, JobOptions, Operation, Step};
use std::ffi::OsString;
use std::path::Path;
use url::Url;

const PROGRESS: &str = "download:OMNICONVERT|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s";

fn youtube_args(playlist: bool, url: &Url) -> Vec<OsString> {
    let mut args = Vec::new();
    let playlist = playlist || url.path() == "/playlist";
    add(
        &mut args,
        &[
            "--ignore-config",
            "--no-plugin-dirs",
            "--no-cache-dir",
            "--no-remote-components",
            "--socket-timeout",
            &crate::config::YOUTUBE_SOCKET_TIMEOUT.as_secs().to_string(),
            "--retries",
            &crate::config::YOUTUBE_RETRIES.to_string(),
            if playlist {
                "--yes-playlist"
            } else {
                "--no-playlist"
            },
        ],
    );
    args
}

pub fn download_probe_step(url: &str, playlist: bool) -> Result<Step, String> {
    let url = validate_youtube_url(url)?;
    let mut args = youtube_args(playlist, &url);
    add(
        &mut args,
        &[
            "--dump-single-json",
            "--skip-download",
            "--no-warnings",
            "--playlist-items",
            "1",
            "--",
            url.as_str(),
        ],
    );
    Ok(new_step(Engine::YtDlp, args))
}

pub(in crate::engine) fn plan_download(options: &JobOptions, stage: &Path) -> Result<Step, String> {
    let url = validate_youtube_url(options.url.as_deref().ok_or("Enter a YouTube URL.")?)?;
    let mut args = youtube_args(options.playlist, &url);
    add(
        &mut args,
        &[
            "--no-overwrites",
            "--restrict-filenames",
            "--windows-filenames",
            "--newline",
            "--progress",
            "--progress-template",
            PROGRESS,
            "-P",
        ],
    );
    args.push(stage.as_os_str().to_owned());
    add(&mut args, &["-o", "%(title).100s [%(id)s].%(ext)s"]);
    match options.operation {
        Operation::DownloadVideo => {
            let format = options.format.as_deref().unwrap_or("mp4");
            if !matches!(format, "mp4" | "mkv") {
                return Err("Video downloads support MP4 and MKV output.".into());
            }
            let selection = options
                .video_selection
                .as_ref()
                .ok_or("Check the available video resolutions before downloading.")?;
            let selector = selection.selector(format)?;
            add(
                &mut args,
                &[
                    "-f",
                    &selector,
                    "--merge-output-format",
                    format,
                    "--remux-video",
                    format,
                ],
            );
        }
        Operation::DownloadAudio => {
            let format = options.format.as_deref().unwrap_or("mp3");
            if !matches!(format, "mp3" | "m4a" | "opus" | "wav" | "flac") {
                return Err("Unsupported download audio format.".into());
            }
            add(
                &mut args,
                &[
                    "-f",
                    "ba/b",
                    "--extract-audio",
                    "--audio-format",
                    format,
                    "--audio-quality",
                    "0",
                ],
            );
        }
        Operation::DownloadThumbnail => add(&mut args, &["--skip-download", "--write-thumbnail"]),
        Operation::DownloadSubtitle => {
            let language = options.subtitle_language.as_deref().unwrap_or("en");
            if language.len() > 25
                || language.is_empty()
                || !language
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
            {
                return Err("Enter a subtitle language code such as en or en-US.".into());
            }
            add(
                &mut args,
                &[
                    "--skip-download",
                    "--write-subs",
                    "--write-auto-subs",
                    "--sub-langs",
                    language,
                    "--sub-format",
                    "vtt/best",
                ],
            );
        }
        _ => return Err("Select a download operation.".into()),
    }
    add(&mut args, &["--", url.as_str()]);
    Ok(new_step(Engine::YtDlp, args))
}
