use super::{add, new_step};
use crate::engine::planning::stage_copy;
use crate::engine::{Engine, FileInfo, JobOptions, Operation, Step};
use std::ffi::OsString;
use std::fs;
use std::path::Path;
use std::sync::atomic::AtomicBool;

fn qualify(path: &Path, prefix: &str, suffix: &str) -> OsString {
    let mut value = OsString::from(prefix);
    value.push(path);
    value.push(suffix);
    value
}

pub(in crate::engine) fn plan_image(
    item: &FileInfo,
    format: &str,
    output: &Path,
    options: &JobOptions,
    stage: &Path,
    index: usize,
    cancelled: &AtomicBool,
) -> Result<Step, String> {
    if !matches!(
        options.operation,
        Operation::Convert | Operation::Compress | Operation::Resize | Operation::StripMetadata
    ) {
        return Err("Select an image operation for this input.".into());
    }
    let relative = Path::new(".").join(".work/magick");
    let workspace = stage.join(&relative);
    fs::create_dir_all(&workspace).map_err(|error| error.to_string())?;
    fs::write(workspace.join("policy.xml"), MAGICK_POLICY).map_err(|error| error.to_string())?;
    let input = relative.join(format!("input-{index}.{}", item.format));
    stage_copy(Path::new(&item.path), &stage.join(&input), cancelled)?;
    let mut args = Vec::new();
    add(
        &mut args,
        &[
            "-limit", "memory", "256MiB", "-limit", "map", "512MiB", "-limit", "disk", "2GiB",
            "-limit", "time", "300",
        ],
    );
    args.push(qualify(&input, &format!("{}:", item.format), "[0]"));
    add(&mut args, &["-auto-orient"]);
    if options.operation == Operation::Resize || options.width.is_some() || options.height.is_some()
    {
        let geometry = match (options.width, options.height) {
            (Some(width), Some(height)) => format!("{width}x{height}"),
            (Some(width), None) => width.to_string(),
            (None, Some(height)) => format!("x{height}"),
            (None, None) => return Err("Enter a width or height to resize an image.".into()),
        };
        add(&mut args, &["-resize", &geometry]);
    }
    if options.strip_metadata || options.operation == Operation::StripMetadata {
        add(&mut args, &["-strip"]);
    }
    if let Some(dpi) = options.dpi {
        add(
            &mut args,
            &["-units", "PixelsPerInch", "-density", &dpi.to_string()],
        );
    }
    if format == "png" {
        // PNG is lossless, so it has no quality setting. Always use the
        // strongest compression, as before when the UI sent a quality value.
        add(&mut args, &["-define", "png:compression-level=9"]);
    } else if let Some(quality) = options
        .quality
        .or((options.operation == Operation::Compress).then_some(75))
    {
        add(&mut args, &["-quality", &quality.to_string()]);
    }
    let relative_output =
        Path::new(".").join(output.file_name().ok_or("Invalid image output filename.")?);
    args.push(qualify(&relative_output, &format!("{format}:"), ""));
    Ok(new_step(Engine::Magick, args))
}

const MAGICK_POLICY: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<policymap>
  <policy domain="delegate" rights="none" pattern="*"/>
  <policy domain="filter" rights="none" pattern="*"/>
  <policy domain="path" rights="none" pattern="@*"/>
  <policy domain="coder" rights="none" pattern="*"/>
  <policy domain="coder" rights="read|write" pattern="{PNG,JPEG,JPG,WEBP,GIF,BMP,TIFF,HEIC,AVIF,ICO,ICON}"/>
  <policy domain="module" rights="none" pattern="*"/>
  <policy domain="module" rights="read|write" pattern="{PNG,JPEG,WEBP,GIF,BMP,TIFF,HEIC,ICON}"/>
  <policy domain="resource" name="width" value="16KP"/>
  <policy domain="resource" name="height" value="16KP"/>
  <policy domain="resource" name="list-length" value="128"/>
</policymap>
"#;
