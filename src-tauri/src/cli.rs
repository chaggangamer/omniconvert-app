use crate::engine::JobOptions;
use crate::queue::{JobRequest, Queue, Status};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::Duration;

const USAGE: &str = "omniconvert convert INPUT... --to FORMAT [--output DIR] [--quality 1-100] [--width PX] [--height PX] [--dpi N] [--pdf-pages RANGE] [--name TEMPLATE] [--strip-metadata]";

pub fn run(args: impl IntoIterator<Item = OsString>) -> Result<(), String> {
    let mut args = args.into_iter();
    match args.next().as_deref().and_then(|value| value.to_str()) {
        Some("convert") => {}
        None | Some("-h" | "--help") => {
            println!("{USAGE}");
            return Ok(());
        }
        _ => return Err(USAGE.into()),
    }
    let mut inputs = Vec::new();
    let mut options = JobOptions::default();
    let mut output = None;
    let mut literal = false;
    while let Some(arg) = args.next() {
        if !literal && arg == "--" {
            literal = true;
            continue;
        }
        if !literal && arg.to_string_lossy().starts_with("--") {
            if arg == "--strip-metadata" {
                options.strip_metadata = true;
                continue;
            }
            let value = args
                .next()
                .ok_or_else(|| format!("Missing value for {}", arg.to_string_lossy()))?;
            if arg == "--output" {
                output = Some(absolute(PathBuf::from(value))?);
                continue;
            }
            let value = value.to_str().ok_or("Option values must be text.")?;
            match arg.to_str() {
                Some("--to") => options.format = Some(value.to_owned()),
                Some("--quality") => options.quality = Some(number(value)?),
                Some("--width") => options.width = Some(number(value)?),
                Some("--height") => options.height = Some(number(value)?),
                Some("--dpi") => options.dpi = Some(number(value)?),
                Some("--pdf-pages") => options.pdf_pages = Some(value.to_owned()),
                Some("--name") => options.naming_template = Some(value.to_owned()),
                _ => return Err(format!("Unknown option: {}", arg.to_string_lossy())),
            }
        } else {
            inputs.push(absolute(PathBuf::from(arg))?);
        }
    }
    if inputs.is_empty() || options.format.is_none() {
        return Err(USAGE.into());
    }
    let output = match output {
        Some(path) => path,
        None => inputs[0].parent().unwrap_or(Path::new(".")).to_path_buf(),
    };
    let data = tempfile::tempdir().map_err(|error| error.to_string())?;
    let queue = Queue::start(data.path().to_path_buf(), output)?;
    let result = (|| {
        let submitted = queue.enqueue(JobRequest {
            inputs,
            options,
            output_dir: None,
        })?;
        loop {
            let job = queue
                .jobs()
                .into_iter()
                .find(|job| job.id == submitted.id)
                .ok_or("Conversion job is missing.")?;
            match job.status {
                Status::Completed => {
                    for path in job.outputs {
                        println!("{}", path.display());
                    }
                    return Ok(());
                }
                Status::Cancelled | Status::Failed => {
                    return Err(job.error.unwrap_or_else(|| "Conversion cancelled.".into()))
                }
                _ => std::thread::sleep(Duration::from_millis(100)),
            }
        }
    })();
    queue.shutdown();
    result
}

fn absolute(path: PathBuf) -> Result<PathBuf, String> {
    std::path::absolute(path).map_err(|error| error.to_string())
}

fn number<T: std::str::FromStr>(value: &str) -> Result<T, String> {
    value
        .parse()
        .map_err(|_| format!("Invalid number: {value}"))
}
