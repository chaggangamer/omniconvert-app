use super::files::{count_outputs, publish, recover, Publication};
use super::{
    check_cancelled, file_error, finish, input_file, message, output_directory, JobRequest, Queue,
    Status, STORAGE_FULL,
};
use crate::dependencies;
use crate::engine::{self, Engine, JobOptions, Operation, Step};
use crate::process::{self, Stream};
use std::collections::{HashMap, VecDeque};
use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

impl Queue {
    pub(super) fn work(&self) {
        loop {
            let (id, request, cancelled) = {
                let mut state = self.lock();
                while state.pending.is_empty() && !self.stop.load(Ordering::Acquire) {
                    state = self
                        .ready
                        .wait(state)
                        .unwrap_or_else(|error| error.into_inner());
                }
                if self.stop.load(Ordering::Acquire) {
                    break;
                }
                let id = state.pending.pop_front().expect("pending job");
                let flag = Arc::clone(&state.cancellation[&id]);
                let entry = state
                    .data
                    .jobs
                    .iter_mut()
                    .find(|entry| entry.view.id == id)
                    .expect("pending job record");
                let request = entry.request.clone();
                entry.view.status = Status::Running;
                if let Err(error) = self.persist(&state.data) {
                    let entry = state
                        .data
                        .jobs
                        .iter_mut()
                        .find(|entry| entry.view.id == id)
                        .expect("pending job record");
                    entry.view.error = Some(format!("Could not save job state: {error}"));
                    finish(&mut entry.view, Status::Failed);
                    state.storage_error = Some(error);
                    state.cancellation.remove(&id);
                    continue;
                }
                (id, request, flag)
            };
            let result = self.execute(&id, &request, &cancelled);
            let mut state = self.lock();
            let index = state
                .data
                .jobs
                .iter()
                .position(|entry| entry.view.id == id)
                .expect("running job record");
            let entry = &mut state.data.jobs[index];
            match result {
                _ if cancelled.load(Ordering::Acquire) => {
                    finish(&mut entry.view, Status::Cancelled)
                }
                Ok(outputs) => {
                    entry.view.progress = Some(100.0);
                    entry.view.outputs = outputs;
                    finish(&mut entry.view, Status::Completed);
                }
                Err(error) => {
                    entry.view.error = Some(error);
                    finish(&mut entry.view, Status::Failed);
                }
            }

            if let Err(error) = self.persist(&state.data) {
                let entry = &mut state.data.jobs[index];
                entry.view.outputs.clear();
                entry.view.error = Some(format!("Could not save job result: {error}"));
                finish(&mut entry.view, Status::Failed);
                state.storage_error = Some(error);
            }
            let entry = &mut state.data.jobs[index];
            if let Err(error) = recover(entry) {
                entry.view.error = Some(match entry.view.error.take() {
                    Some(previous) => format!("{previous}\nCould not recover job files: {error}"),
                    None => format!("Could not recover job files: {error}"),
                });
            }
            state.cancellation.remove(&id);
            if let Err(error) = self.persist(&state.data) {
                let entry = &mut state.data.jobs[index];
                entry.view.error = Some(format!("Could not save job state: {error}"));
                state.storage_error = Some(error);
            }
        }
    }

    fn update(&self, id: &str, metrics: Metrics) {
        if let Some(entry) = self
            .lock()
            .data
            .jobs
            .iter_mut()
            .find(|entry| entry.view.id == id)
        {
            entry.view.progress = metrics.progress;
            entry.view.speed = metrics.speed;
            entry.view.eta = metrics.eta;
        }
    }

    fn execute(
        &self,
        id: &str,
        request: &JobRequest,
        cancelled: &AtomicBool,
    ) -> Result<Vec<PathBuf>, String> {
        check_cancelled(cancelled)?;
        let output = output_directory(
            request
                .output_dir
                .as_ref()
                .ok_or("Output directory is missing.")?,
        )?;
        let seed = tempfile::Builder::new()
            .prefix(".omniconvert-")
            .tempfile()
            .map_err(file_error)?;
        let stage = output.join(seed.path().file_name().ok_or("Staging name is missing.")?);
        seed.close().map_err(message)?;
        self.record_stage(id, stage.clone())?;
        fs::create_dir(&stage).map_err(file_error)?;
        fs::write(stage.join(".owner"), id).map_err(file_error)?;
        let options = self.media_options(request, &stage, cancelled)?;
        let steps = engine::plan(&request.inputs, &options, &stage, cancelled)?;
        let mut binaries = HashMap::new();
        let mut ffprobe = None;
        let total = steps.len();
        for (index, mut step) in steps.into_iter().enumerate() {
            check_cancelled(cancelled)?;
            let binary = if let Some(path) = binaries.get(&step.engine) {
                PathBuf::clone(path)
            } else {
                let path = resolve(step.engine, &self.managed)?;
                binaries.insert(step.engine, path.clone());
                path
            };
            let previous_count = if step.expected.is_none() {
                count_outputs(&stage)?
            } else {
                0
            };
            if let Some(first_pass) = step.first_pass.take() {
                let final_args = std::mem::replace(&mut step.args, first_pass);
                let mut command = self.build_command(&step, &binary, &stage)?;
                let mut last_error = String::new();
                let mut storage_full = false;
                let status = process::run(&mut command, cancelled, None, |stream, line| {
                    if stream == Stream::Stderr && !line.trim().is_empty() {
                        storage_full |= engine_reported_storage_full(line);
                        last_error = line.chars().take(650).collect();
                    }
                })?;
                if !status.success() {
                    if storage_full {
                        return Err(STORAGE_FULL.into());
                    }
                    return Err(format!("FFmpeg first pass failed: {last_error}"));
                }
                step.args = final_args;
            }
            let duration = if step.engine == Engine::Ffmpeg {
                let binary =
                    ffprobe.get_or_insert_with(|| resolve(Engine::Ffprobe, &self.managed).ok());
                binary
                    .as_ref()
                    .zip(input_arg(&step.args))
                    .and_then(|(binary, path)| self.media_duration(binary, path, &stage, cancelled))
            } else {
                None
            };
            self.update(
                id,
                Metrics {
                    progress: (total > 1).then_some(index as f64 * 100.0 / total as f64),
                    ..Metrics::default()
                },
            );
            loop {
                let mut command = self.build_command(&step, &binary, &stage)?;
                let mut recent_errors = VecDeque::new();
                let mut pdf_stderr = String::new();
                let mut youtube_forbidden = false;
                let mut storage_full = false;
                let mut metrics = Metrics::default();
                let status = process::run(&mut command, cancelled, None, |stream, line| {
                    if stream == Stream::Stderr && !line.trim().is_empty() {
                        if step.engine == Engine::Qpdf && pdf_stderr.len() < 16_384 {
                            let remaining = 16_384 - pdf_stderr.len();
                            pdf_stderr.push_str(
                                &line[..line.floor_char_boundary(remaining.min(line.len()))],
                            );
                            pdf_stderr.push('\n');
                        }
                        youtube_forbidden |=
                            step.engine == Engine::YtDlp && line.contains("HTTP Error 403");
                        storage_full |= engine_reported_storage_full(line);
                        if recent_errors.len() == 8 {
                            recent_errors.pop_front();
                        }
                        recent_errors.push_back(line.chars().take(650).collect::<String>());
                    }
                    if stream == Stream::Stdout && metrics.parse(step.engine, duration, line) {
                        let mut shown = metrics.clone();
                        shown.progress = metrics.progress.map(|value| {
                            ((index as f64 + value / 100.0) * 100.0 / total as f64).min(99.9)
                        });
                        self.update(id, shown);
                    }
                })?;
                if status.success() {
                    break;
                }
                if step.engine == Engine::Qpdf && status.code() == Some(3) {
                    let detail = if pdf_stderr.trim().is_empty() {
                        "QPDF returned a warning."
                    } else {
                        pdf_stderr.trim()
                    };
                    if let Some(entry) = self
                        .lock()
                        .data
                        .jobs
                        .iter_mut()
                        .find(|entry| entry.view.id == id)
                    {
                        match &mut entry.view.warning {
                            Some(warning) => {
                                warning.push('\n');
                                warning.push_str(detail);
                            }
                            None => entry.view.warning = Some(detail.into()),
                        }
                    }
                    break;
                }
                if storage_full {
                    return Err(STORAGE_FULL.into());
                }
                if let Some(fallback) = step.fallback.take() {
                    check_cancelled(cancelled)?;
                    if let Some(path) = &step.expected {
                        match fs::remove_file(path) {
                            Ok(()) => {}
                            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                            Err(error) => return Err(message(error)),
                        }
                    }
                    if let Some(entry) = self
                        .lock()
                        .data
                        .jobs
                        .iter_mut()
                        .find(|entry| entry.view.id == id)
                    {
                        entry.view.warning = Some(
                            "Hardware encoding failed. Retrying with software encoding.".into(),
                        );
                    }
                    step.args = fallback;
                    continue;
                }
                if youtube_forbidden {
                    return Err("YouTube refused the download (HTTP 403). Update yt-dlp in Dependencies and try again from a normal home or mobile connection. Some networks and VPNs are blocked.".into());
                }
                let details = recent_errors.into_iter().collect::<Vec<_>>().join("\n");
                return Err(if details.is_empty() {
                    format!("{} exited with {status}.", step.engine.id())
                } else {
                    format!("{} exited with {status}.\n{details}", step.engine.id())
                });
            }
            let produced_output = if let Some(path) = &step.expected {
                fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_file())
            } else {
                count_outputs(&stage)? > previous_count
            };
            if !produced_output {
                return Err(format!(
                    "{} finished without producing the requested output.",
                    step.engine.id()
                ));
            }
        }
        publish(
            &stage,
            &output,
            request.options.operation.is_download(),
            cancelled,
            |publication| self.record_move(id, publication),
        )
    }

    fn record_stage(&self, id: &str, path: PathBuf) -> Result<(), String> {
        let mut state = self.lock();
        let index = state
            .data
            .jobs
            .iter()
            .position(|entry| entry.view.id == id)
            .ok_or("Job not found.")?;
        state.data.jobs[index].stage = Some(path);
        if let Err(error) = self.persist(&state.data) {
            state.data.jobs[index].stage = None;
            return Err(error);
        }
        Ok(())
    }

    fn record_move(&self, id: &str, publication: Publication) -> Result<(), String> {
        let mut state = self.lock();
        let index = state
            .data
            .jobs
            .iter()
            .position(|entry| entry.view.id == id)
            .ok_or("Job not found.")?;
        state.data.jobs[index].publications.push(publication);
        if let Err(error) = self.persist(&state.data) {
            state.data.jobs[index].publications.pop();
            return Err(error);
        }
        Ok(())
    }

    fn media_options(
        &self,
        request: &JobRequest,
        stage: &Path,
        cancelled: &AtomicBool,
    ) -> Result<JobOptions, String> {
        let mut options = request.options.clone();
        let Some(media) = options.media.as_mut() else {
            return Ok(options);
        };
        let Some(size) = media.target_mib.take() else {
            return Ok(options);
        };
        if !(1..=4096).contains(&size) || request.inputs.len() != 1 || media.bitrate.is_some() {
            return Err(
                "Target size needs one video, 1–4096 MiB and no explicit video bitrate.".into(),
            );
        }
        let probe = resolve(Engine::Ffprobe, &self.managed)?;
        let duration = self
            .media_duration(&probe, &request.inputs[0], stage, cancelled)
            .ok_or("Could not determine the duration for the target size.")?;
        let remaining = duration - media.start.unwrap_or(0.0);
        let edited =
            media.duration.unwrap_or(remaining).min(remaining) / media.speed.unwrap_or(1.0);
        if !edited.is_finite() || edited <= 0.0 {
            return Err("The selected time range is empty.".into());
        }
        let bitrate = (f64::from(size) * 8.0 * 1024.0 * 1024.0 * 0.97 / edited / 1000.0)
            - f64::from(media.audio_bitrate.unwrap_or(128));
        if !(32.0..=250_000.0).contains(&bitrate) {
            return Err("The target size gives a bitrate outside the encoder range.".into());
        }
        media.bitrate = Some(bitrate.floor() as u32);
        Ok(options)
    }

    pub fn preview_media(&self, mut request: JobRequest) -> Result<Vec<Vec<String>>, String> {
        if request.inputs.len() != 1
            || !matches!(
                request.options.operation,
                Operation::Convert | Operation::Compress | Operation::StripMetadata
            )
        {
            return Err("Select one video or audio file to preview FFmpeg arguments.".into());
        }
        request.inputs[0] = input_file(&request.inputs[0])?;
        if !matches!(
            engine::detect(&request.inputs[0])?.kind,
            engine::Kind::Video | engine::Kind::Audio
        ) {
            return Err("Choose a video or audio source.".into());
        }
        let stage = tempfile::tempdir().map_err(message)?;
        let options = self.media_options(&request, stage.path(), &self.stop)?;
        let step = engine::plan(&request.inputs, &options, stage.path(), &self.stop)?
            .pop()
            .ok_or("Could not plan FFmpeg arguments.")?;
        Ok(step
            .first_pass
            .into_iter()
            .chain([step.args])
            .chain(step.fallback)
            .map(|args| {
                std::iter::once("ffmpeg".into())
                    .chain(args.into_iter().map(|arg| {
                        arg.to_string_lossy().replace(
                            stage.path().to_string_lossy().as_ref(),
                            "<job-staging-folder>",
                        )
                    }))
                    .collect()
            })
            .collect())
    }

    fn media_duration(
        &self,
        binary: &Path,
        input: &Path,
        cwd: &Path,
        cancelled: &AtomicBool,
    ) -> Option<f64> {
        let step = engine::probe_media_step(input).ok()?;
        let mut command = self.build_command(&step, binary, cwd).ok()?;
        let mut duration = None;
        let status = process::run(
            &mut command,
            cancelled,
            Some(Duration::from_secs(12)),
            |stream, line| {
                if stream == Stream::Stdout {
                    duration = positive(line);
                }
            },
        )
        .ok()?;
        if status.success() {
            duration
        } else {
            None
        }
    }

    pub(super) fn build_command(
        &self,
        step: &Step,
        binary: &Path,
        cwd: &Path,
    ) -> Result<Command, String> {
        let mut command = Command::new(binary);
        process::clean_environment(&mut command, binary.as_os_str());
        command.current_dir(step.cwd.as_deref().unwrap_or(cwd));
        let temp = cwd.join(".work/engine-temp");
        fs::create_dir_all(&temp).map_err(message)?;
        command
            .env("TEMP", &temp)
            .env("TMP", &temp)
            .env("TMPDIR", &temp);
        if step.engine == Engine::Magick {
            fs::create_dir_all(cwd.join(".work/magick")).map_err(message)?;
            command.env("MAGICK_CONFIGURE_PATH", cwd.join(".work/magick"));
            command.env("MAGICK_TEMPORARY_PATH", &temp);
        }
        if step.engine == Engine::Calibre {
            let config = cwd.join(".work/calibre-config");
            fs::create_dir_all(&config).map_err(message)?;
            command.env("CALIBRE_CONFIG_DIRECTORY", config);
            command.env("CALIBRE_TEMP_DIR", &temp);
        }
        if step.engine == Engine::YtDlp {
            let deno = dependencies::resolve("deno", &self.managed)?;
            command.env("DENO_DIR", temp.join("deno"));
            let mut runtime = OsString::from("deno:");
            runtime.push(deno);
            command
                .args(["--no-js-runtimes", "--js-runtimes"])
                .arg(runtime);
            if let Ok(ffmpeg) = resolve(Engine::Ffmpeg, &self.managed) {
                command.arg("--ffmpeg-location").arg(ffmpeg);
            } else if !step
                .args
                .iter()
                .any(|arg| arg == "--skip-download" || arg == "--dump-single-json")
            {
                return Err("Install FFmpeg before downloading video or audio.".into());
            }
        }
        command.args(&step.args);
        Ok(command)
    }
}

#[derive(Clone, Default)]
struct Metrics {
    progress: Option<f64>,
    speed: Option<String>,
    eta: Option<String>,
    elapsed_media: Option<f64>,
}

impl Metrics {
    fn parse(&mut self, engine: Engine, duration: Option<f64>, line: &str) -> bool {
        if engine == Engine::YtDlp {
            let Some(payload) = line.strip_prefix("OMNICONVERT|") else {
                return false;
            };
            let fields = payload.split('|').collect::<Vec<_>>();
            let [downloaded, exact, estimate, speed, eta] = fields.as_slice() else {
                return false;
            };
            self.progress = positive(exact)
                .or_else(|| positive(estimate))
                .zip(non_negative(downloaded))
                .map(|(total, done)| (done * 100.0 / total).clamp(0.0, 100.0));
            self.speed = positive(speed).map(|value| format!("{:.1} MiB/s", value / 1_048_576.0));
            self.eta = non_negative(eta).map(format_eta);
            return true;
        }
        if engine != Engine::Ffmpeg {
            return false;
        }
        if let Some(value) = line.strip_prefix("out_time_us=") {
            self.elapsed_media = non_negative(value).map(|time| time / 1_000_000.0);
            self.progress = duration
                .zip(self.elapsed_media)
                .map(|(total, elapsed)| (elapsed * 100.0 / total).clamp(0.0, 100.0));
        } else if let Some(value) = line.strip_prefix("speed=") {
            let rate = positive(value.trim().trim_end_matches('x'));
            self.speed = rate.map(|value| format!("{value:.2}x"));
            self.eta = duration
                .zip(self.elapsed_media)
                .zip(rate)
                .map(|((total, elapsed), rate)| format_eta((total - elapsed).max(0.0) / rate));
        } else {
            return line.starts_with("progress=");
        }
        false
    }
}

pub(super) fn resolve(engine: Engine, managed: &Path) -> Result<PathBuf, String> {
    let id = match engine {
        Engine::YtDlp => "yt-dlp-ejs",
        Engine::Magick => "imagemagick",
        _ => engine.id(),
    };
    dependencies::resolve(id, managed)
}

fn input_arg(args: &[OsString]) -> Option<&Path> {
    args.windows(2)
        .find(|pair| pair[0] == "-i")
        .map(|pair| Path::new(&pair[1]))
}

fn positive(input: &str) -> Option<f64> {
    non_negative(input).filter(|value| *value > 0.0)
}

fn non_negative(input: &str) -> Option<f64> {
    input
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|value| value.is_finite() && *value >= 0.0)
}

fn format_eta(seconds: f64) -> String {
    let seconds = seconds.ceil() as u64;
    if seconds >= 3600 {
        format!("{}h {:02}m", seconds / 3600, seconds % 3600 / 60)
    } else if seconds >= 60 {
        format!("{}m {:02}s", seconds / 60, seconds % 60)
    } else {
        format!("{seconds}s")
    }
}

fn engine_reported_storage_full(line: &str) -> bool {
    let line = line.to_ascii_lowercase();
    line.contains("no space left on device") || line.contains("not enough space on the disk")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explains_full_disk_errors_without_classifying_other_write_errors_as_full() {
        let full = io::Error::from(io::ErrorKind::StorageFull);
        assert_eq!(file_error(full), STORAGE_FULL);
        assert!(engine_reported_storage_full(
            "av_interleaved_write_frame(): No space left on device"
        ));
        assert!(engine_reported_storage_full(
            "There is not enough space on the disk."
        ));
        assert!(!engine_reported_storage_full(
            "Could not write file: Permission denied"
        ));
    }

    #[test]
    fn reports_progress_from_engine_data() {
        let mut metrics = Metrics::default();
        metrics.parse(Engine::Ffmpeg, Some(40.0), "out_time_us=10000000");
        metrics.parse(Engine::Ffmpeg, Some(40.0), "speed=2x");
        assert!(metrics.parse(Engine::Ffmpeg, Some(40.0), "progress=continue"));
        assert_eq!(metrics.progress, Some(25.0));
        assert_eq!(metrics.eta.as_deref(), Some("15s"));
        assert!(metrics.parse(Engine::YtDlp, None, "OMNICONVERT|250|NA|1000|1048576|20"));
        assert_eq!(metrics.progress, Some(25.0));
        assert_eq!(metrics.speed.as_deref(), Some("1.0 MiB/s"));
    }
}
