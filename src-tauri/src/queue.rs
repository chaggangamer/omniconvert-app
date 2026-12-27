use crate::engine::{self, FileInfo, JobOptions, Operation};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

mod downloads;
mod execution;
mod files;
mod watch;

pub use downloads::DownloadInfo;
use files::{recover, Publication};

const MAX_JOBS: usize = 200;
const MAX_PENDING: usize = 600;
const MAX_INPUTS: usize = 500;
const DUPLICATE_WINDOW_MS: u64 = 30_000;
const STORAGE_FULL: &str =
    "A drive ran out of space. Free space and retry, or start a new job in another folder.";

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    pub output_dir: PathBuf,
    pub theme: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct JobRequest {
    pub inputs: Vec<PathBuf>,
    pub options: JobOptions,
    pub output_dir: Option<PathBuf>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Queued,
    Running,
    Completed,
    Failed,
    Cancelled,
}

impl Status {
    fn active(self) -> bool {
        matches!(self, Self::Queued | Self::Running)
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobView {
    pub id: String,
    pub label: String,
    pub operation: Operation,
    pub status: Status,
    pub progress: Option<f64>,
    pub speed: Option<String>,
    pub eta: Option<String>,
    pub error: Option<String>,
    #[serde(default)]
    pub warning: Option<String>,
    pub outputs: Vec<PathBuf>,
    pub created_at: u64,
    pub finished_at: Option<u64>,
}

#[derive(Clone, Deserialize, Serialize)]
struct JobEntry {
    request: JobRequest,
    #[serde(default)]
    fingerprint: Option<String>,
    #[serde(default)]
    stage: Option<PathBuf>,
    #[serde(default)]
    publications: Vec<Publication>,
    view: JobView,
}

#[derive(Deserialize, Serialize, Clone, PartialEq, Eq)]
pub struct WatchRule {
    pub folder: PathBuf,
    pub output: PathBuf,
    pub format: String,
}

#[derive(Deserialize, Serialize)]
struct Data {
    settings: Settings,
    #[serde(default)]
    watch: Option<WatchRule>,
    jobs: VecDeque<JobEntry>,
    next_id: u64,
}

struct State {
    data: Data,
    pending: VecDeque<String>,
    cancellation: HashMap<String, Arc<AtomicBool>>,
    storage_error: Option<String>,
}

pub struct Queue {
    state: Mutex<State>,
    ready: Condvar,
    stop: AtomicBool,
    active_probe: Mutex<Option<Arc<AtomicBool>>>,
    state_file: PathBuf,
    startup_notice: Option<String>,
    _instance_lock: fs::File,
    workers: Mutex<Vec<thread::JoinHandle<()>>>,
    managed: PathBuf,
}

impl Queue {
    pub fn start(app_data: PathBuf, output_dir: PathBuf) -> Result<Arc<Self>, String> {
        fs::create_dir_all(&app_data).map_err(message)?;
        let instance_lock = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(app_data.join("instance.lock"))
            .map_err(message)?;
        instance_lock
            .try_lock()
            .map_err(|error| format!("Could not lock OmniConvert local data: {error}"))?;
        let state_file = app_data.join("state.json");
        let empty = || Data {
            settings: Settings {
                output_dir,
                theme: "system".into(),
            },
            watch: None,
            jobs: VecDeque::new(),
            next_id: 1,
        };
        let (mut data, startup_notice) = match fs::read(&state_file) {
            Ok(bytes) => match serde_json::from_slice(&bytes) {
                Ok(data) => (data, None),
                Err(_) => {
                    let backup = corrupt_backup(&state_file)?;
                    (
                        empty(),
                        Some(format!(
                            "Settings and history could not be read. Started empty. Backup: {}",
                            backup.display()
                        )),
                    )
                }
            },
            Err(error) if error.kind() == io::ErrorKind::NotFound => (empty(), None),
            Err(error) => return Err(message(error)),
        };
        let mut recovery_errors = Vec::new();
        let mut pending = VecDeque::new();
        let mut cancellation = HashMap::new();
        for entry in data.jobs.iter_mut().rev() {
            if entry.view.status == Status::Queued
                && entry.stage.is_none()
                && entry.publications.is_empty()
            {
                let id = entry.view.id.clone();
                cancellation.insert(id.clone(), Arc::new(AtomicBool::new(false)));
                pending.push_back(id);
                continue;
            }
            if entry.view.status.active() {
                entry.view.status = Status::Failed;
                entry.view.error = Some(
                    "OmniConvert closed before this job finished. Retry to run it again.".into(),
                );
                entry.view.finished_at = Some(now());
                entry.view.speed = None;
                entry.view.eta = None;
            }
            if let Err(error) = recover(entry) {
                recovery_errors.push(format!("Job {}: {error}", entry.view.id));
                entry.view.error = Some(format!("Could not recover job files: {error}"));
            }
        }
        let queue = Arc::new(Self {
            state: Mutex::new(State {
                data,
                pending,
                cancellation,
                storage_error: (!recovery_errors.is_empty()).then(|| recovery_errors.join("\n")),
            }),
            ready: Condvar::new(),
            stop: AtomicBool::new(false),
            active_probe: Mutex::new(None),
            state_file,
            startup_notice,
            _instance_lock: instance_lock,
            workers: Mutex::new(Vec::new()),
            managed: app_data.join("engines"),
        });
        {
            let state = queue.lock();
            queue.persist(&state.data)?;
        }
        for index in 0..2 {
            let worker = Arc::clone(&queue);
            let spawn = thread::Builder::new()
                .name(format!("omniconvert-worker-{index}"))
                .spawn(move || worker.work());
            match spawn {
                Ok(handle) => queue.workers.lock().expect("worker handles").push(handle),
                Err(error) => {
                    queue.shutdown();
                    return Err(message(error));
                }
            }
        }
        let watcher = Arc::clone(&queue);
        match thread::Builder::new()
            .name("omniconvert-watch".into())
            .spawn(move || watcher.watch())
        {
            Ok(handle) => queue.workers.lock().expect("worker handles").push(handle),
            Err(error) => {
                queue.shutdown();
                return Err(message(error));
            }
        }
        Ok(queue)
    }

    pub fn data_dir(&self) -> &Path {
        self.state_file.parent().expect("state directory")
    }

    pub fn startup_notice(&self) -> Option<&str> {
        self.startup_notice.as_deref()
    }

    pub fn managed(&self) -> &Path {
        &self.managed
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|error| error.into_inner())
    }

    pub fn jobs(&self) -> Vec<JobView> {
        self.lock()
            .data
            .jobs
            .iter()
            .map(|entry| entry.view.clone())
            .collect()
    }

    pub fn settings(&self) -> Settings {
        self.lock().data.settings.clone()
    }

    pub fn storage_error(&self) -> Option<String> {
        self.lock().storage_error.clone()
    }

    pub fn save_settings(&self, mut settings: Settings) -> Result<Settings, String> {
        if !matches!(settings.theme.as_str(), "dark" | "light" | "system") {
            return Err("Choose a light, dark, or system theme.".into());
        }
        settings.output_dir = output_directory(&settings.output_dir)?;
        let mut state = self.lock();
        let previous = std::mem::replace(&mut state.data.settings, settings.clone());
        if let Err(error) = self.persist(&state.data) {
            state.data.settings = previous;
            return Err(error);
        }
        state.storage_error = None;
        Ok(settings)
    }

    pub fn clear_history(&self) -> Result<(), String> {
        let mut state = self.lock();
        let previous = state.data.jobs.clone();
        state
            .data
            .jobs
            .retain(|entry| entry.view.status.active() || entry.stage.is_some());
        if let Err(error) = self.persist(&state.data) {
            state.data.jobs = previous;
            return Err(error);
        }
        state.storage_error = None;
        Ok(())
    }

    pub fn can_open(&self, path: &Path) -> Result<PathBuf, String> {
        let path = dunce::canonicalize(path).map_err(message)?;
        let state = self.lock();
        if path.is_file() {
            if !state
                .data
                .jobs
                .iter()
                .any(|entry| entry.view.outputs.contains(&path))
            {
                return Err("This file is outside your saved outputs.".into());
            }
            return path
                .parent()
                .map(Path::to_path_buf)
                .ok_or("Output folder is missing.".into());
        }
        if !path.is_dir() {
            return Err("Choose an output directory.".into());
        }
        let allowed = dunce::canonicalize(&state.data.settings.output_dir)
            .ok()
            .as_ref()
            == Some(&path)
            || state.data.jobs.iter().any(|entry| {
                entry
                    .view
                    .outputs
                    .iter()
                    .any(|file| file.parent() == Some(path.as_path()))
            });
        if allowed {
            Ok(path)
        } else {
            Err("This folder is outside your saved outputs.".into())
        }
    }

    pub fn saved_result(&self, path: &Path) -> Result<PathBuf, String> {
        let path = dunce::canonicalize(path).map_err(message)?;
        if path.is_file()
            && self
                .lock()
                .data
                .jobs
                .iter()
                .any(|entry| entry.view.outputs.contains(&path))
        {
            Ok(path)
        } else {
            Err("This file is outside your saved outputs.".into())
        }
    }

    pub fn enqueue(&self, request: JobRequest) -> Result<JobView, String> {
        self.submit(request, false)
    }

    fn submit(&self, mut request: JobRequest, repeat: bool) -> Result<JobView, String> {
        if request.inputs.len() > MAX_INPUTS {
            return Err(format!("Add at most {MAX_INPUTS} files per job."));
        }
        if request.options.operation.is_download() {
            if !request.inputs.is_empty() {
                return Err("A download job accepts a YouTube URL.".into());
            }
            let url = request
                .options
                .url
                .as_deref()
                .ok_or("Enter a YouTube URL.")?;
            request.options.url = Some(engine::validate_youtube_url(url)?.into());
        } else if request.inputs.is_empty() {
            return Err("Select at least one input file.".into());
        }
        for path in &mut request.inputs {
            *path = input_file(path)?;
        }
        let requested = request
            .output_dir
            .take()
            .unwrap_or_else(|| self.settings().output_dir);
        if requested.as_os_str().is_empty() {
            return Err("Choose an output folder before starting a job.".into());
        }
        request.output_dir = Some(output_directory(&requested)?);
        request.options.video_selection = None;
        let fingerprint = fingerprint(&request)?;
        if !repeat {
            if let Some(view) = duplicate(&self.lock(), &fingerprint) {
                return Ok(view);
            }
        }
        self.select_download(&mut request.options)?;
        let mut state = self.lock();
        if !repeat {
            if let Some(view) = duplicate(&state, &fingerprint) {
                return Ok(view);
            }
        }
        if self.stop.load(Ordering::Acquire) || state.cancellation.len() >= MAX_PENDING {
            return Err("The queue cannot accept another job right now.".into());
        }
        let id = state.data.next_id.to_string();
        let next_id = state
            .data
            .next_id
            .checked_add(1)
            .ok_or("Job ID limit reached.")?;
        let view = JobView {
            id: id.clone(),
            label: label(&request),
            operation: request.options.operation,
            status: Status::Queued,
            progress: None,
            speed: None,
            eta: None,
            error: None,
            warning: None,
            outputs: vec![],
            created_at: now(),
            finished_at: None,
        };
        state.data.jobs.push_front(JobEntry {
            request,
            fingerprint: Some(fingerprint),
            stage: None,
            publications: Vec::new(),
            view: view.clone(),
        });
        let pruned = if state.data.jobs.len() > MAX_JOBS {
            state
                .data
                .jobs
                .iter()
                .rposition(|entry| !entry.view.status.active() && entry.stage.is_none())
                .and_then(|index| state.data.jobs.remove(index).map(|entry| (index, entry)))
        } else {
            None
        };
        state.data.next_id = next_id;
        if let Err(error) = self.persist(&state.data) {
            state.data.next_id -= 1;
            state.data.jobs.pop_front();
            if let Some((index, entry)) = pruned {
                state.data.jobs.insert(index, entry);
            }
            return Err(error);
        }
        state.storage_error = None;
        state
            .cancellation
            .insert(id.clone(), Arc::new(AtomicBool::new(false)));
        state.pending.push_back(id);
        self.ready.notify_one();
        Ok(view)
    }

    pub fn cancel(&self, id: &str) -> Result<(), String> {
        let mut state = self.lock();
        let flag = state
            .cancellation
            .get(id)
            .cloned()
            .ok_or("This job is no longer active.")?;
        let entry = state
            .data
            .jobs
            .iter_mut()
            .find(|entry| entry.view.id == id)
            .ok_or("Job not found.")?;
        flag.store(true, Ordering::Release);
        if entry.view.status == Status::Queued {
            finish(&mut entry.view, Status::Cancelled);
            state.pending.retain(|item| item != id);
            state.cancellation.remove(id);
            self.record(&mut state);
        }
        Ok(())
    }

    pub fn retry(&self, id: &str) -> Result<JobView, String> {
        let mut request = self.request_for(id, &[Status::Failed, Status::Cancelled])?;
        request.options.video_selection = None;
        let fingerprint = fingerprint(&request)?;
        self.select_download(&mut request.options)?;
        let mut state = self.lock();
        if self.stop.load(Ordering::Acquire) || state.cancellation.len() >= MAX_PENDING {
            return Err("The queue cannot accept another job right now.".into());
        }
        let index = state
            .data
            .jobs
            .iter()
            .position(|entry| entry.view.id == id)
            .ok_or("Job not found.")?;
        let previous = state.data.jobs[index].clone();
        if !matches!(previous.view.status, Status::Failed | Status::Cancelled) {
            return Err("Only failed or cancelled jobs can be retried.".into());
        }
        if previous.stage.is_some() {
            return Err("The previous attempt still needs file recovery. Restart OmniConvert before retrying.".into());
        }
        let entry = &mut state.data.jobs[index];
        entry.request = request;
        entry.fingerprint = Some(fingerprint);
        entry.view.status = Status::Queued;
        entry.view.error = None;
        entry.view.warning = None;
        entry.view.progress = None;
        entry.view.speed = None;
        entry.view.eta = None;
        entry.view.finished_at = None;
        entry.view.outputs.clear();
        let view = entry.view.clone();
        if let Err(error) = self.persist(&state.data) {
            state.data.jobs[index] = previous;
            return Err(error);
        }
        state.storage_error = None;
        state
            .cancellation
            .insert(id.into(), Arc::new(AtomicBool::new(false)));
        state.pending.push_back(id.into());
        self.ready.notify_one();
        Ok(view)
    }

    pub fn repeat(&self, id: &str) -> Result<JobView, String> {
        self.submit(self.request_for(id, &[Status::Completed])?, true)
    }

    fn request_for(&self, id: &str, allowed: &[Status]) -> Result<JobRequest, String> {
        let state = self.lock();
        let entry = state
            .data
            .jobs
            .iter()
            .find(|entry| entry.view.id == id)
            .ok_or("Job not found.")?;
        if !allowed.contains(&entry.view.status) {
            return Err("The job status does not allow that action.".into());
        }
        Ok(entry.request.clone())
    }

    pub fn shutdown(&self) {
        {
            let active = self.active_probe.lock().expect("probe state");
            if let Some(flag) = &*active {
                flag.store(true, Ordering::Release);
            }
        }
        {
            let mut state = self.lock();
            self.stop.store(true, Ordering::Release);
            for flag in state.cancellation.values() {
                flag.store(true, Ordering::Release);
            }
            for entry in &mut state.data.jobs {
                if entry.view.status == Status::Queued {
                    finish(&mut entry.view, Status::Cancelled);
                }
            }
            self.ready.notify_all();
            self.record(&mut state);
        }
        let workers = std::mem::take(&mut *self.workers.lock().expect("worker handles"));
        for worker in workers {
            let _ = worker.join();
        }
    }

    fn persist(&self, data: &Data) -> Result<(), String> {
        let parent = self.state_file.parent().expect("state directory");
        let mut file = tempfile::NamedTempFile::new_in(parent).map_err(file_error)?;
        serde_json::to_writer(file.as_file_mut(), data).map_err(|error| {
            if error.io_error_kind() == Some(io::ErrorKind::StorageFull) {
                STORAGE_FULL.into()
            } else {
                message(error)
            }
        })?;
        file.as_file_mut().flush().map_err(file_error)?;
        file.as_file().sync_all().map_err(file_error)?;
        file.persist(&self.state_file)
            .map_err(|error| file_error(error.error))?;
        Ok(())
    }

    fn record(&self, state: &mut State) {
        state.storage_error = self.persist(&state.data).err();
    }
}

fn corrupt_backup(state_file: &Path) -> Result<PathBuf, String> {
    let stamp = now();
    for index in 0..1_000 {
        let name = if index == 0 {
            format!("state.json.corrupt-{stamp}")
        } else {
            format!("state.json.corrupt-{stamp}-{index}")
        };
        let backup = state_file.with_file_name(name);
        if !backup.try_exists().map_err(message)? {
            fs::rename(state_file, &backup)
                .map_err(|error| format!("Could not save corrupt settings: {error}"))?;
            return Ok(backup);
        }
    }
    Err("Could not find a name for the settings backup.".into())
}

fn fingerprint(request: &JobRequest) -> Result<String, String> {
    let mut inputs = Vec::with_capacity(request.inputs.len());
    for path in &request.inputs {
        let metadata = fs::metadata(path).map_err(message)?;
        inputs.push((path, metadata.len(), metadata.modified().map_err(message)?));
    }
    serde_json::to_string(&(inputs, &request.options, &request.output_dir)).map_err(message)
}

fn duplicate(state: &State, fingerprint: &str) -> Option<JobView> {
    let time = now();
    state
        .data
        .jobs
        .iter()
        .find(|entry| {
            entry.fingerprint.as_deref() == Some(fingerprint)
                && (entry.view.status.active()
                    || (entry.view.status == Status::Completed
                        && entry.view.finished_at.is_some_and(|finished| {
                            time.saturating_sub(finished) <= DUPLICATE_WINDOW_MS
                        })))
        })
        .map(|entry| entry.view.clone())
}

pub fn inspect_files(paths: Vec<PathBuf>, allow_unknown: bool) -> Result<Vec<FileInfo>, String> {
    if paths.len() > MAX_INPUTS {
        return Err(format!("Add at most {MAX_INPUTS} files."));
    }
    paths
        .iter()
        .map(|path| engine::detect_allow_unknown(&input_file(path)?, allow_unknown))
        .collect()
}

fn input_file(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute() {
        return Err("Select files using absolute paths.".into());
    }
    let absolute =
        dunce::canonicalize(path).map_err(|error| format!("{}: {error}", path.display()))?;
    if !fs::metadata(&absolute).map_err(message)?.is_file() {
        return Err(format!("{} is not a regular file.", path.display()));
    }
    Ok(absolute)
}

fn output_directory(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute() {
        return Err("Select an absolute output directory.".into());
    }
    fs::create_dir_all(path).map_err(file_error)?;
    let absolute = dunce::canonicalize(path).map_err(message)?;
    if !absolute.is_dir() {
        return Err("Select a directory for output files.".into());
    }
    Ok(absolute)
}

fn label(request: &JobRequest) -> String {
    match request.inputs.as_slice() {
        [] => request
            .options
            .url
            .clone()
            .unwrap_or_else(|| "Media download".into()),
        [path] => path
            .file_name()
            .unwrap_or(path.as_os_str())
            .to_string_lossy()
            .into_owned(),
        paths => format!("{} files", paths.len()),
    }
}

fn finish(view: &mut JobView, status: Status) {
    view.status = status;
    view.finished_at = Some(now());
    view.speed = None;
    view.eta = None;
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn file_error(error: io::Error) -> String {
    if error.kind() == io::ErrorKind::StorageFull {
        STORAGE_FULL.into()
    } else {
        message(error)
    }
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn check_cancelled(cancelled: &AtomicBool) -> Result<(), String> {
    if cancelled.load(Ordering::Acquire) {
        Err("Cancelled".into())
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod limit_tests {
    use super::{MAX_INPUTS, MAX_PENDING};

    // The desktop app queues one job per file, so a full batch of files must fit.
    #[test]
    fn a_full_batch_of_files_fits_in_the_pending_queue() {
        assert!(MAX_PENDING >= MAX_INPUTS);
    }
}
