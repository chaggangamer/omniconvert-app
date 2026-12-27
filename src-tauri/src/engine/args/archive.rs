use super::{add, new_step};
use crate::engine::planning::{check_cancelled, safe_stem, stage_copy, unique_name, ARCHIVES};
use crate::engine::validation::{canonical_file, normalize};
use crate::engine::{Engine, FileInfo, JobOptions, Operation, Step};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

pub(in crate::engine) fn plan_archive(
    inputs: &[PathBuf],
    options: &JobOptions,
    stage: &Path,
    cancelled: &AtomicBool,
) -> Result<Step, String> {
    let format = normalize(options.format.as_deref().unwrap_or("zip"));
    if !ARCHIVES.contains(&format.as_str()) {
        return Err("Archive output must be ZIP or 7z.".into());
    }
    let directory = stage.join(".work").join("archive-inputs");
    fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    let mut args = Vec::new();
    add(
        &mut args,
        &["a", &format!("-t{format}"), "-mx=7", "-spd", "--"],
    );
    let output = stage.join(format!("archive.{format}"));
    args.push(output.as_os_str().to_owned());
    let mut names = std::collections::HashSet::new();
    for input in inputs {
        check_cancelled(cancelled)?;
        let input = canonical_file(input)?;
        let extension = input
            .extension()
            .and_then(|part| part.to_str())
            .unwrap_or_default();
        let extension = extension
            .chars()
            .filter(|value| value.is_ascii_alphanumeric())
            .take(20)
            .collect::<String>();
        let stem = unique_name(&safe_stem(&input), &extension, &mut names);
        let name = if extension.is_empty() {
            stem
        } else {
            format!("{stem}.{extension}")
        };
        let target = directory.join(name);
        stage_copy(&input, &target, cancelled)?;
        args.push(target.into_os_string());
    }
    let mut step = new_step(Engine::SevenZip, args);
    step.expected = Some(output);
    Ok(step)
}

pub(in crate::engine) fn plan_archive_conversion(
    item: &FileInfo,
    format: &str,
    output: &Path,
    stage: &Path,
    index: usize,
    operation: Operation,
    cancelled: &AtomicBool,
) -> Result<Step, String> {
    if operation != Operation::Convert || item.format != "zip" || format != "7z" {
        return Err("Archive conversion supports ZIP input and 7z output.".into());
    }
    let directory = stage.join(".work").join(format!("archive-{index}"));
    fs::create_dir_all(directory.parent().ok_or("Invalid archive workspace.")?)
        .map_err(|error| error.to_string())?;
    crate::archive::extract_zip(Path::new(&item.path), &directory, cancelled)?;
    let mut args = Vec::new();
    add(&mut args, &["a", "-t7z", "-mx=7", "-spd"]);
    args.push(output.as_os_str().to_owned());
    add(&mut args, &["--", "."]);
    let mut step = new_step(Engine::SevenZip, args);
    step.cwd = Some(directory);
    Ok(step)
}
