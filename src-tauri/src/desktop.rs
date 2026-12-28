use crate::dependencies::{self, DependencyStatus};
use crate::drops::{self, DroppedStore};
use crate::engine::FileInfo;
use crate::queue::{self, DownloadInfo, JobRequest, JobView, Queue, Settings, WatchRule};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{Manager, RunEvent, State};
use tauri_plugin_opener::OpenerExt;

async fn background<T: Send + 'static>(
    operation: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(operation)
        .await
        .map_err(|error| error.to_string())?
}



/// The dropped files recorded from native drop events: opaque ids with name,
/// size and type. Paths never leave this process through these commands.
#[tauri::command]
fn dropped_list(store: State<'_, Arc<DroppedStore>>) -> Vec<drops::DroppedEntry> {
    store.list()
}

/// One bounded chunk of a dropped file, addressed by its opaque id.
#[tauri::command]
fn dropped_read(
    store: State<'_, DroppedStore>,
    id: u64,
    offset: u64,
    length: u64,
) -> Result<Vec<u8>, String> {
    drops::read_chunk(&store, id, offset, length)
}

/// A small extension map — enough for the tools that read dropped files.
pub fn mime_for(name: &str) -> String {
    let extension = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "zip" => "application/zip",
        "epub" => "application/epub+zip",
        "txt" | "md" | "csv" | "json" | "toml" | "yaml" | "yml" | "xml" | "html" => "text/plain",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" | "flac" | "m4a" | "aac" => "audio/mp4",
        "mp4" | "webm" | "mov" | "mkv" | "avi" => "video/mp4",
        _ => "application/octet-stream",
    }
    .to_string()
}

#[tauri::command]
async fn inspect_files(
    paths: Vec<PathBuf>,
    allow_unknown: Option<bool>,
) -> Result<Vec<FileInfo>, String> {
    background(move || queue::inspect_files(paths, allow_unknown.unwrap_or(false))).await
}

#[tauri::command]
async fn conversion_capabilities(
    paths: Vec<PathBuf>,
    operation: crate::engine::Operation,
) -> Result<crate::engine::ConversionCapabilities, String> {
    background(move || {
        crate::engine::conversion_capabilities(&queue::inspect_files(paths, true)?, operation)
    })
    .await
}

#[tauri::command]
fn list_jobs(queue: State<'_, Arc<Queue>>) -> Vec<JobView> {
    queue.jobs()
}

#[tauri::command]
async fn enqueue(queue: State<'_, Arc<Queue>>, request: JobRequest) -> Result<JobView, String> {
    let queue = Arc::clone(queue.inner());
    background(move || queue.enqueue(request)).await
}

#[tauri::command]
async fn cancel_job(queue: State<'_, Arc<Queue>>, id: String) -> Result<(), String> {
    let queue = Arc::clone(queue.inner());
    background(move || queue.cancel(&id)).await
}

#[tauri::command]
async fn retry_job(queue: State<'_, Arc<Queue>>, id: String) -> Result<JobView, String> {
    let queue = Arc::clone(queue.inner());
    background(move || queue.retry(&id)).await
}

#[tauri::command]
async fn repeat_job(queue: State<'_, Arc<Queue>>, id: String) -> Result<JobView, String> {
    let queue = Arc::clone(queue.inner());
    background(move || queue.repeat(&id)).await
}

#[tauri::command]
fn get_settings(queue: State<'_, Arc<Queue>>) -> Settings {
    queue.settings()
}

#[tauri::command]
async fn save_settings(
    queue: State<'_, Arc<Queue>>,
    settings: Settings,
) -> Result<Settings, String> {
    let queue = Arc::clone(queue.inner());
    background(move || queue.save_settings(settings)).await
}

#[tauri::command]
async fn clear_history(queue: State<'_, Arc<Queue>>) -> Result<(), String> {
    let queue = Arc::clone(queue.inner());
    background(move || queue.clear_history()).await
}

#[tauri::command]
async fn list_dependencies(queue: State<'_, Arc<Queue>>) -> Result<Vec<DependencyStatus>, String> {
    let managed = queue.managed().to_path_buf();
    background(move || Ok(dependencies::detect_all(&managed))).await
}

#[tauri::command]
async fn install_dependency(
    queue: State<'_, Arc<Queue>>,
    id: String,
) -> Result<DependencyStatus, String> {
    let managed = queue.managed().to_path_buf();
    background(move || dependencies::install(&id, &managed)).await
}

#[tauri::command]
fn install_progress(id: String) -> Option<String> {
    dependencies::install_progress(&id)
}

#[tauri::command]
fn cancel_install(id: String) -> Result<(), String> {
    dependencies::cancel_install(&id)
}

#[tauri::command]
async fn probe_download(
    queue: State<'_, Arc<Queue>>,
    url: String,
    playlist: Option<bool>,
) -> Result<DownloadInfo, String> {
    let queue = Arc::clone(queue.inner());
    background(move || queue.probe_download(&url, playlist.unwrap_or(false))).await
}

#[tauri::command]
fn cancel_probe(queue: State<'_, Arc<Queue>>) -> Result<(), String> {
    queue.cancel_probe()
}

#[tauri::command]
fn open_output_folder(
    app: tauri::AppHandle,
    queue: State<'_, Arc<Queue>>,
    path: PathBuf,
) -> Result<(), String> {
    let path = queue.can_open(&path)?;
    app.opener()
        .open_path(path.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn watch_rule(queue: State<'_, Arc<Queue>>) -> Option<WatchRule> {
    queue.watch_rule()
}

#[tauri::command]
async fn save_watch(
    queue: State<'_, Arc<Queue>>,
    rule: Option<WatchRule>,
) -> Result<Option<WatchRule>, String> {
    let queue = Arc::clone(queue.inner());
    background(move || queue.save_watch(rule)).await
}

#[tauri::command]
fn open_result(
    app: tauri::AppHandle,
    queue: State<'_, Arc<Queue>>,
    path: PathBuf,
) -> Result<(), String> {
    let path = queue.saved_result(&path)?;
    let info = crate::engine::detect(&path)?;
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    if ![
        "png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "avif", "pdf", "mp4", "mkv", "webm",
        "mov", "avi", "mp3", "wav", "flac", "ogg", "m4a", "opus", "txt", "csv",
    ]
    .contains(&extension.to_ascii_lowercase().as_str())
        || info.outputs.is_empty()
    {
        return Err("Open this format from its output folder.".into());
    }
    app.opener()
        .open_path(path.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn result_thumbnail(queue: State<'_, Arc<Queue>>, path: PathBuf) -> Result<Vec<u8>, String> {
    let queue = Arc::clone(queue.inner());
    background(move || {
        use std::io::Read;
        let path = queue.saved_result(&path)?;
        let info = crate::engine::detect(&path)?;
        let mut file = std::fs::File::open(path).map_err(|error| error.to_string())?;
        const LIMIT: u64 = 300 * 1024;
        if !matches!(info.format.as_str(), "png" | "jpg" | "webp")
            || file.metadata().map_err(|error| error.to_string())?.len() > LIMIT
        {
            return Ok(Vec::new());
        }
        let mut bytes = Vec::new();
        (&mut file)
            .take(LIMIT + 1)
            .read_to_end(&mut bytes)
            .map_err(|error| error.to_string())?;
        bytes.truncate(if bytes.len() as u64 > LIMIT {
            0
        } else {
            bytes.len()
        });
        Ok(bytes)
    })
    .await
}

#[tauri::command]
async fn preview_media(
    queue: State<'_, Arc<Queue>>,
    request: JobRequest,
) -> Result<Vec<Vec<String>>, String> {
    let queue = Arc::clone(queue.inner());
    background(move || queue.preview_media(request)).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Diagnostics {
    data_dir: PathBuf,
    engine_dir: PathBuf,
    storage_error: Option<String>,
    startup_notice: Option<String>,
    platform: String,
    version: &'static str,
}

#[tauri::command]
fn get_diagnostics(queue: State<'_, Arc<Queue>>) -> Diagnostics {
    Diagnostics {
        data_dir: queue.data_dir().to_path_buf(),
        engine_dir: queue.managed().to_path_buf(),
        storage_error: queue.storage_error(),
        startup_notice: queue.startup_notice().map(str::to_owned),
        platform: format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
        version: env!("CARGO_PKG_VERSION"),
    }
}

/// Save bytes from the webview through a native save dialog. Returns the
/// chosen absolute path, or None when the user cancelled. Success here is a
/// real file on disk — the UI may show "Saved <name>" only after this.
#[tauri::command]
async fn save_file(
    app: tauri::AppHandle,
    bytes: Vec<u8>,
    file_name: String,
    mime: String,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let file_name = sanitize_save_name(&file_name);
    // blocking_save_file parks its thread; run it off the async runtime.
    let dialog = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_file_name(&file_name)
            .blocking_save_file()
    })
    .await
    .map_err(|error| error.to_string())?;
    let Some(path) = dialog else {
        return Ok(None); // dialog closed without a choice
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    std::fs::write(&path, &bytes).map_err(|error| format!("could not write the file: {}", error))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

fn sanitize_save_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() { "output.bin".into() } else { trimmed.to_string() }
}

/// Open a file saved through save_file, or its containing folder, with the
/// system default handler. Absolute + existing keeps arbitrary paths out.
#[tauri::command]
async fn open_saved(
    app: tauri::AppHandle,
    kind: String,
    path: String,
) -> Result<(), String> {
    let path = std::path::PathBuf::from(&path);
    if !path.is_absolute() || !path.exists() {
        return Err("that file is not on this disk anymore".into());
    }
    match kind.as_str() {
        "file" => app
            .opener()
            .open_path(path.to_string_lossy().into_owned(), None::<&str>)
            .map_err(|error| error.to_string()),
        "folder" => {
            let dir = path.parent().ok_or("the file has no folder")?;
            app.opener()
                .open_path(dir.to_string_lossy().into_owned(), None::<&str>)
                .map_err(|error| error.to_string())
        }
        other => Err(format!("unknown open kind '{}'", other)),
    }
}

pub fn run() -> Result<(), tauri::Error> {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_data = app.path().app_local_data_dir()?;
            let output = match app.path().download_dir() {
                Ok(directory) => directory.join("OmniConvert"),
                Err(_) => PathBuf::new(),
            };
            let queue = Queue::start(app_data, output)?;
            app.manage(queue);
            let store = Arc::new(DroppedStore::new());
            app.manage(store.clone());
            // Native drop events are recorded here, in Rust. JavaScript only
            // ever receives the opaque ids that dropped_list hands out.
            let drop_store = Arc::clone(&store);
            if let Some(window) = app.get_webview_window("main") {
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                        for path in paths {
                            let _ = drop_store.record(path.clone());
                        }
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            dropped_list,
            dropped_read,
            inspect_files,
            conversion_capabilities,
            list_jobs,
            enqueue,
            cancel_job,
            retry_job,
            repeat_job,
            get_settings,
            save_settings,
            clear_history,
            list_dependencies,
            install_dependency,
            install_progress,
            cancel_install,
            probe_download,
            cancel_probe,
            open_output_folder,
            watch_rule,
            save_watch,
            open_result,
            save_file,
            open_saved,
            result_thumbnail,
            preview_media,
            get_diagnostics
        ])
        .build(tauri::generate_context!())?;
    app.run(|app, event| {
        if matches!(event, RunEvent::Exit) {
            app.state::<Arc<Queue>>().shutdown();
        }
    });
    Ok(())
}
