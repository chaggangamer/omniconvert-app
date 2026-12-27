use super::args::archive::plan_archive;
use super::args::archive::plan_archive_conversion;
use super::args::ffmpeg::plan_av;
use super::args::ffmpeg::plan_concat;
use super::args::imagemagick::plan_image;
use super::args::libreoffice::plan_office;
use super::args::qpdf::plan_pdf;
use super::args::qpdf::plan_pdf_merge;
use super::args::yt_dlp::plan_download;
use super::args::{add, new_step};
use super::validation::{normalize, AUDIO, VIDEOS};
use super::{detect, Engine, FileInfo, JobOptions, Kind, Operation, Step};
use serde::Serialize;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

pub(super) const ARCHIVES: &[&str] = &["zip", "7z"];

pub fn plan(
    inputs: &[PathBuf],
    options: &JobOptions,
    stage: &Path,
    cancelled: &AtomicBool,
) -> Result<Vec<Step>, String> {
    let operation = options.operation;
    check_cancelled(cancelled)?;
    if options
        .quality
        .is_some_and(|quality| !(1..=100).contains(&quality))
    {
        return Err("Quality must be from 1 to 100.".into());
    }
    if [options.width, options.height]
        .into_iter()
        .flatten()
        .any(|value| !(1..=16384).contains(&value))
    {
        return Err("Width and height must be from 1 to 16384 pixels.".into());
    }
    if options.dpi.is_some_and(|dpi| !(1..=2400).contains(&dpi)) {
        return Err("DPI must be from 1 to 2400.".into());
    }
    if options.naming_template.as_ref().is_some_and(|name| {
        name.len() > 160
            || name.trim().is_empty()
            || !name
                .replace("{name}", "")
                .replace("{format}", "")
                .chars()
                .all(|c| c.is_alphanumeric() || " -_.".contains(c))
    }) {
        return Err("Use letters, numbers, spaces, dots, dashes, underscores, {name} or {format} in the naming template.".into());
    }
    if operation.is_download() {
        return Ok(vec![plan_download(options, stage)?]);
    }
    if inputs.is_empty() {
        return Err("Select at least one input file.".into());
    }
    if operation == Operation::Archive {
        return Ok(vec![plan_archive(inputs, options, stage, cancelled)?]);
    }
    let items = inputs
        .iter()
        .map(|path| detect(path))
        .collect::<Result<Vec<_>, _>>()?;
    if operation != Operation::Convert && !allows(&items, operation) {
        let capabilities = conversion_capabilities(&items, operation)?;
        return Err(capabilities
            .error
            .unwrap_or("Choose a tool for these files.")
            .into());
    }
    if operation == Operation::PdfMerge {
        return Ok(vec![plan_pdf_merge(&items, stage)?]);
    }
    if operation == Operation::VideoConcat {
        return Ok(vec![plan_concat(&items, stage, cancelled)?]);
    }
    let mut steps = Vec::with_capacity(items.len());
    let mut names = std::collections::HashSet::new();
    for item in &items {
        check_cancelled(cancelled)?;
        let output_format = output_format(item, options)?;
        let path = Path::new(&item.path);
        let name = safe_stem(path);
        let suffix = match operation {
            Operation::Compress => "-compressed",
            Operation::Resize => "-resized",
            Operation::StripMetadata => "-clean",
            Operation::PdfSplit => "-page",
            Operation::Convert if output_format == item.format => "-converted",
            _ => "",
        };
        let stem = if let Some(template) = &options.naming_template {
            safe_stem(&PathBuf::from(format!(
                "{}.tmp",
                template
                    .replace("{name}", &name)
                    .replace("{format}", &output_format)
            )))
        } else {
            format!("{name}{suffix}")
        };
        let stem = unique_name(&stem, &output_format, &mut names);
        let output = stage.join(format!("{stem}.{output_format}"));
        let mut step = match item.kind {
            Kind::Image => plan_image(
                item,
                &output_format,
                &output,
                options,
                stage,
                steps.len(),
                cancelled,
            )?,
            Kind::Video | Kind::Audio => {
                let mut burn_path = None;
                if let Some(media) = options.media.as_ref() {
                    if media.burn_subtitles {
                        let source = media
                            .subtitle_file
                            .as_ref()
                            .ok_or("Choose a subtitle file to burn in.")?;
                        let subtitle = detect(source)?;
                        if subtitle.kind != Kind::Subtitle {
                            return Err("Choose an SRT, ASS or VTT subtitle file.".into());
                        }
                        let work = stage.join(".work");
                        fs::create_dir_all(&work).map_err(|error| error.to_string())?;
                        let relative = format!(".work/caption-{}.{}", steps.len(), subtitle.format);
                        stage_copy(Path::new(&subtitle.path), &stage.join(&relative), cancelled)?;
                        burn_path = Some(relative);
                    }
                }
                plan_av(item, &output_format, &output, options, burn_path.as_deref())?
            }
            Kind::Subtitle => {
                if operation != Operation::Convert {
                    return Err("Subtitles support conversion only.".into());
                }
                let mut args = Vec::new();
                let demuxer = crate::media::subtitle_codec(&item.format);
                add(
                    &mut args,
                    &[
                        "-nostdin",
                        "-v",
                        "error",
                        "-n",
                        "-protocol_whitelist",
                        "file",
                        "-f",
                        demuxer,
                        "-i",
                        &item.path,
                        "-map",
                        "0:s:0",
                        "-c:s",
                        crate::media::subtitle_codec(&output_format),
                    ],
                );
                args.push(output.as_os_str().to_owned());
                new_step(Engine::Ffmpeg, args)
            }
            Kind::Pdf => plan_pdf(item, &output, options)?,
            Kind::Document | Kind::Spreadsheet => plan_office(
                item,
                &output_format,
                &output,
                stage,
                steps.len(),
                options.operation,
                cancelled,
            )?,
            Kind::Ebook => {
                if operation != Operation::Convert {
                    return Err("Ebooks support conversion only.".into());
                }
                let workspace = stage.join(".work").join(format!("ebook-{}", steps.len()));
                fs::create_dir_all(&workspace).map_err(|error| error.to_string())?;
                let input = workspace.join(format!("input.{}", item.format));
                stage_copy(path, &input, cancelled)?;
                new_step(
                    Engine::Calibre,
                    [input.into_os_string(), output.as_os_str().to_owned()],
                )
            }
            Kind::Archive => plan_archive_conversion(
                item,
                &output_format,
                &output,
                stage,
                steps.len(),
                options.operation,
                cancelled,
            )?,
            Kind::Unknown => return Err("Unsupported input format.".into()),
        };
        if operation != Operation::PdfSplit {
            step.expected = Some(output);
        }
        steps.push(step);
    }
    Ok(steps)
}

pub(super) fn check_cancelled(cancelled: &AtomicBool) -> Result<(), String> {
    if cancelled.load(Ordering::Relaxed) {
        Err("Cancelled.".into())
    } else {
        Ok(())
    }
}

pub(super) fn stage_copy(
    source: &Path,
    target: &Path,
    cancelled: &AtomicBool,
) -> Result<(), String> {
    let io_error = |error| format!("Could not stage {}: {error}", source.display());
    let mut source = File::open(source).map_err(io_error)?;
    let mut target = File::create_new(target).map_err(io_error)?;
    let mut buffer = vec![0; 1024 * 1024];
    loop {
        check_cancelled(cancelled)?;
        let bytes = source.read(&mut buffer).map_err(io_error)?;
        if bytes == 0 {
            return Ok(());
        }
        target.write_all(&buffer[..bytes]).map_err(io_error)?;
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionCapabilities {
    pub operations: Vec<Operation>,
    pub formats: Vec<String>,
    pub defaults: Vec<String>,
    pub hardware_formats: Vec<&'static str>,
    pub metadata: bool,
    pub advanced_media: bool,
    pub error: Option<&'static str>,
}

pub(super) const CONCAT_FORMATS: &[&str] = &["mp4", "mkv", "mov", "webm"];
const EDITABLE: &[Kind] = &[Kind::Image, Kind::Video, Kind::Audio, Kind::Pdf];

fn allows(items: &[FileInfo], operation: Operation) -> bool {
    let Some(first) = items.first() else {
        return false;
    };
    match operation {
        Operation::Convert => first
            .outputs
            .iter()
            .any(|format| items.iter().all(|item| item.outputs.contains(format))),
        Operation::Compress | Operation::StripMetadata => {
            items.iter().all(|item| EDITABLE.contains(&item.kind))
        }
        Operation::Resize => items.iter().all(|item| item.kind == Kind::Image),
        Operation::PdfMerge | Operation::PdfSplit => {
            (operation == Operation::PdfSplit || items.len() >= 2)
                && items.iter().all(|item| item.kind == Kind::Pdf)
        }
        Operation::VideoConcat => {
            items.len() >= 2
                && CONCAT_FORMATS.contains(&first.format.as_str())
                && items
                    .iter()
                    .all(|item| item.kind == Kind::Video && item.format == first.format)
        }
        Operation::Archive => true,
        _ => false,
    }
}

pub fn conversion_capabilities(
    items: &[FileInfo],
    operation: Operation,
) -> Result<ConversionCapabilities, String> {
    let operations = [
        Operation::Convert,
        Operation::Compress,
        Operation::Resize,
        Operation::StripMetadata,
        Operation::PdfMerge,
        Operation::PdfSplit,
        Operation::VideoConcat,
        Operation::Archive,
    ]
    .into_iter()
    .filter(|operation| allows(items, *operation))
    .collect::<Vec<_>>();
    let formats = if operation == Operation::Archive {
        ARCHIVES.iter().map(|format| (*format).to_owned()).collect()
    } else {
        items
            .first()
            .into_iter()
            .flat_map(|file| &file.outputs)
            .filter(|format| {
                items.iter().all(|item| item.outputs.contains(format))
                    && (operation != Operation::Compress || format.as_str() != "gif")
            })
            .cloned()
            .collect()
    };
    let mut defaults: Vec<String> = if operation == Operation::Compress && allows(items, operation)
    {
        let options = JobOptions {
            operation,
            ..JobOptions::default()
        };
        items
            .iter()
            .map(|item| output_format(item, &options))
            .collect::<Result<Vec<_>, _>>()?
    } else {
        Vec::new()
    };
    defaults.sort();
    defaults.dedup();
    let error =
        (!items.is_empty() && !operations.contains(&operation)).then_some(match operation {
            Operation::Convert => {
                "These files do not share an output format. Try separate batches."
            }
            Operation::Compress | Operation::StripMetadata => {
                "Choose image, audio, video or PDF files."
            }
            Operation::Resize => "Choose image files to resize.",
            Operation::PdfMerge => "Choose at least two PDF files.",
            Operation::PdfSplit => "Choose PDF files to split.",
            Operation::VideoConcat => "Choose matching MP4, MKV, MOV or WebM clips.",
            _ => "Choose a tool for these files.",
        });
    let hardware_formats = if items.iter().any(|file| file.kind == Kind::Video) {
        vec!["mp4", "mkv", "mov"]
    } else {
        Vec::new()
    };
    Ok(ConversionCapabilities {
        operations,
        formats,
        defaults,
        hardware_formats,
        error,
        metadata: items.iter().any(|item| EDITABLE.contains(&item.kind)),
        advanced_media: !items.is_empty() && items.iter().all(|item| item.kind == Kind::Video),
    })
}

pub(super) fn output_format(item: &FileInfo, options: &JobOptions) -> Result<String, String> {
    let operation = options.operation;
    let requested = options.format.as_deref().map(normalize);
    if matches!(operation, Operation::StripMetadata | Operation::PdfSplit) {
        return Ok(item.format.clone());
    }
    let format = requested.unwrap_or_else(|| {
        if operation == Operation::Compress
            && item.kind == Kind::Video
            && !VIDEOS.contains(&item.format.as_str())
        {
            "mp4".into()
        } else if operation == Operation::Compress
            && item.kind == Kind::Audio
            && !AUDIO.contains(&item.format.as_str())
        {
            "mp3".into()
        } else if operation == Operation::Convert && !item.outputs.contains(&item.format) {
            item.outputs
                .first()
                .cloned()
                .unwrap_or_else(|| item.format.clone())
        } else {
            item.format.clone()
        }
    });
    if !item.outputs.contains(&format) {
        return Err(format!("{} cannot produce {format} output.", item.name));
    }
    Ok(format)
}

pub(super) fn safe_stem(path: &Path) -> String {
    let name = path.file_stem().unwrap_or_default().to_string_lossy();
    let mut name = name
        .chars()
        .map(|value| {
            if value.is_control()
                || matches!(
                    value,
                    '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '%' | '[' | ']' | '@'
                )
            {
                '_'
            } else {
                value
            }
        })
        .collect::<String>();
    name.truncate(name.floor_char_boundary(200));
    let name = name.trim_matches(['.', ' ']);
    if name.is_empty() {
        "output".into()
    } else if !crate::archive::windows_safe_name(name) {
        format!("_{name}")
    } else {
        name.into()
    }
}

pub(super) fn unique_name(
    stem: &str,
    extension: &str,
    names: &mut std::collections::HashSet<String>,
) -> String {
    if names.insert(format!("{stem}.{extension}").to_lowercase()) {
        return stem.to_owned();
    }
    for number in 2.. {
        let name = format!("{stem}-{number}");
        if names.insert(format!("{name}.{extension}").to_lowercase()) {
            return name;
        }
    }
    unreachable!()
}
