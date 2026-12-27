use super::execution::resolve;
use super::{check_cancelled, message, Queue};
use crate::engine::{self, Engine, JobOptions, Operation};
use crate::process::{self, Stream};
use serde::{Deserialize, Serialize};
use std::fs;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

struct ProbeRequest<'a> {
    slot: &'a Mutex<Option<Arc<AtomicBool>>>,
    flag: Arc<AtomicBool>,
}

impl Drop for ProbeRequest<'_> {
    fn drop(&mut self) {
        *self.slot.lock().expect("probe state") = None;
    }
}

impl Queue {
    fn begin_probe(&self) -> Result<ProbeRequest<'_>, String> {
        let mut slot = self.active_probe.lock().expect("probe state");
        if slot.is_some() {
            return Err("A download check is already running.".into());
        }
        let flag = Arc::new(AtomicBool::new(false));
        *slot = Some(Arc::clone(&flag));
        Ok(ProbeRequest {
            slot: &self.active_probe,
            flag,
        })
    }

    pub fn cancel_probe(&self) -> Result<(), String> {
        let active = self.active_probe.lock().expect("probe state");
        let flag = active.as_ref().ok_or("The download check has ended.")?;
        flag.store(true, Ordering::Release);
        Ok(())
    }

    pub fn probe_download(&self, url: &str, playlist: bool) -> Result<DownloadInfo, String> {
        let probe = self.begin_probe()?;
        self.probe_with_cancel(url, playlist, &probe.flag)
    }

    fn probe_with_cancel(
        &self,
        url: &str,
        playlist: bool,
        cancelled: &AtomicBool,
    ) -> Result<DownloadInfo, String> {
        check_cancelled(cancelled)?;
        let step = engine::download_probe_step(url, playlist)?;
        let binary = resolve(Engine::YtDlp, &self.managed)?;
        let stage = tempfile::tempdir().map_err(message)?;
        let mut command = self.build_command(&step, &binary, stage.path())?;
        let mut raw = String::new();
        let mut truncated = false;
        let mut last_error = None;
        let status = process::run(
            &mut command,
            cancelled,
            Some(crate::config::YOUTUBE_PROBE_DEADLINE),
            |stream, line| match stream {
                Stream::Stdout => {
                    const MAX_RESPONSE: usize = 16 * 1024 * 1024;
                    if line.len() + 1 <= MAX_RESPONSE - raw.len() {
                        raw.push_str(line);
                        raw.push('\n');
                    } else {
                        truncated = true;
                    }
                }
                Stream::Stderr if line.starts_with("ERROR:") => {
                    last_error = Some(line.chars().take(1000).collect::<String>());
                }
                _ => {}
            },
        )
        .map_err(probe_process_error)?;
        if !status.success() && raw.trim().is_empty() && !truncated {
            return Err(last_error.unwrap_or_else(|| format!("yt-dlp exited with {status}.")));
        }
        let info = if truncated {
            Err(ProbeError::Truncated)
        } else {
            decode_probe(&raw)
        };
        let info = info.map_err(|error| {
            let excerpt: String = raw.chars().take(512).collect();
            let path = self.data_dir().join("probe-error.log");
            match fs::write(&path, format!("{error:?}\n{excerpt}")) {
                Ok(()) => format!("{} See {}.", error.message(), path.display()),
                Err(write_error) => format!(
                    "{} Could not save the probe log: {write_error}.",
                    error.message()
                ),
            }
        })?;
        if !status.success() {
            return Err(last_error.unwrap_or_else(|| format!("yt-dlp exited with {status}.")));
        }
        let formats = match info.entries.into_iter().next() {
            Some(Some(first)) => first.formats,
            Some(None) => return Err("The first playlist video is unavailable.".into()),
            None => info.formats,
        };
        let choices = crate::download::choices(&formats);
        Ok(DownloadInfo {
            title: info.title,
            formats,
            choices,
        })
    }

    pub(super) fn select_download(&self, options: &mut JobOptions) -> Result<(), String> {
        if options.operation != Operation::DownloadVideo {
            return Ok(());
        }
        let url = options.url.as_deref().ok_or("Enter a YouTube URL.")?;
        let format = options.format.as_deref().unwrap_or("mp4");
        if !matches!(format, "mp4" | "mkv") {
            return Err("Video downloads support MP4 and MKV output.".into());
        }
        let info = self.probe_with_cancel(url, options.playlist, &self.stop)?;
        options.video_selection = info
            .choices
            .into_iter()
            .find(|choice| {
                choice.container == format
                    && options
                        .resolution
                        .is_none_or(|height| height == choice.height)
            })
            .map(|choice| choice.selection);
        if options.video_selection.is_none() {
            let container = format.to_uppercase();
            return Err(match options.resolution {
                Some(height) => format!("{height}p is unavailable for {container}. Check the available resolutions again."),
                None => format!("No video with audio is available for {container}. Choose another container."),
            });
        }
        Ok(())
    }
}

fn probe_process_error(error: String) -> String {
    if error == process::DEADLINE_ERROR {
        "The YouTube check timed out. Check your connection and try again.".into()
    } else {
        error
    }
}

#[derive(Debug, PartialEq, Eq)]
enum ProbeError {
    NotJson,
    Truncated,
    Unexpected,
}

impl ProbeError {
    fn message(&self) -> &'static str {
        match self {
            Self::NotJson => "yt-dlp returned data that is not JSON. Check for a network sign-in page and try again.",
            Self::Truncated => "yt-dlp returned incomplete metadata. Check the connection and try again.",
            Self::Unexpected => "yt-dlp returned an unexpected metadata format. Update yt-dlp and try again.",
        }
    }
}

fn decode_probe(raw: &str) -> Result<DownloadMetadata, ProbeError> {
    let json: serde_json::Value = serde_json::from_str(raw).map_err(|error| {
        if error.is_eof() && !raw.trim().is_empty() {
            ProbeError::Truncated
        } else {
            ProbeError::NotJson
        }
    })?;
    if json.get("formats").is_none() && json.get("entries").is_none() {
        return Err(ProbeError::Unexpected);
    }
    serde_json::from_value(json).map_err(|_| ProbeError::Unexpected)
}

#[derive(Deserialize)]
struct DownloadMetadata {
    title: String,
    #[serde(default)]
    formats: Vec<crate::download::Format>,
    #[serde(default)]
    entries: Vec<Option<DownloadMetadata>>,
}

#[derive(Serialize)]
pub struct DownloadInfo {
    title: String,
    formats: Vec<crate::download::Format>,
    choices: Vec<crate::download::Choice>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deadline_explains_how_to_retry_a_youtube_check() {
        let root = tempfile::tempdir().unwrap();
        let queue = Queue::start(root.path().join("data"), root.path().join("out")).unwrap();
        let probe = queue.begin_probe().unwrap();
        let result = process::run(
            &mut crate::test_child::command("wait"),
            &probe.flag,
            Some(std::time::Duration::from_millis(150)),
            |_, _| {},
        )
        .map_err(probe_process_error);
        assert_eq!(
            result.unwrap_err(),
            "The YouTube check timed out. Check your connection and try again."
        );
        drop(probe);
        assert!(queue.begin_probe().is_ok());
        queue.shutdown();
    }

    #[test]
    fn cancelling_a_probe_does_not_cancel_the_next_probe() {
        let root = tempfile::tempdir().unwrap();
        let queue = Queue::start(root.path().join("data"), root.path().join("out")).unwrap();
        let probe = queue.begin_probe().unwrap();
        assert!(queue.begin_probe().is_err());
        queue.cancel_probe().unwrap();
        assert!(check_cancelled(&probe.flag).is_err());
        drop(probe);
        let next = queue.begin_probe().unwrap();
        assert!(check_cancelled(&next.flag).is_ok());
        drop(next);
        queue.shutdown();
    }

    #[test]
    fn classifies_probe_response_failures() {
        for (payload, expected) in [
            ("<html>Sign in</html>", ProbeError::NotJson),
            ("{\"title\":", ProbeError::Truncated),
            (r#"{"title":"Missing formats"}"#, ProbeError::Unexpected),
            (
                r#"{"title":"Wrong shape","formats":{}}"#,
                ProbeError::Unexpected,
            ),
        ] {
            assert_eq!(decode_probe(payload).err(), Some(expected));
        }
        assert!(decode_probe(r#"{"title":"Video","formats":[]}"#).is_ok());
    }
}
