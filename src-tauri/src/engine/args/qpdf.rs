use super::{add, new_step};
use crate::engine::{Engine, FileInfo, JobOptions, Kind, Operation, Step};
use std::path::Path;

pub(in crate::engine) fn plan_pdf_merge(items: &[FileInfo], stage: &Path) -> Result<Step, String> {
    if items.len() < 2 || items.iter().any(|item| item.kind != Kind::Pdf) {
        return Err("Select at least two PDF files to merge.".into());
    }
    let mut args = Vec::new();
    add(&mut args, &["--empty", "--pages"]);
    for item in items {
        add(&mut args, &[&item.path, "1-z"]);
    }
    args.push("--".into());
    let output = stage.join("merged.pdf");
    args.push(output.as_os_str().to_owned());
    let mut step = new_step(Engine::Qpdf, args);
    step.expected = Some(output);
    Ok(step)
}

pub(in crate::engine) fn plan_pdf(
    item: &FileInfo,
    output: &Path,
    options: &JobOptions,
) -> Result<Step, String> {
    let mut args = Vec::new();
    add(&mut args, &[&item.path]);
    match options.operation {
        Operation::Convert => {}
        Operation::Compress => add(
            &mut args,
            &[
                "--object-streams=generate",
                "--recompress-flate",
                "--compression-level=9",
            ],
        ),
        Operation::PdfSplit => add(&mut args, &["--split-pages"]),
        Operation::StripMetadata => {}
        _ => return Err("Select a PDF operation for this input.".into()),
    }
    if options.strip_metadata || options.operation == Operation::StripMetadata {
        add(&mut args, &["--remove-info", "--remove-metadata"]);
    }
    if let Some(pages) = &options.pdf_pages {
        if options.operation != Operation::Convert
            || pages.len() > 120
            || !pages.split(',').all(|range| {
                let mut parts = range.split('-');
                let valid = |part: &str| part.parse::<u32>().is_ok_and(|page| page > 0);
                parts.next().is_some_and(valid)
                    && parts.next().is_none_or(valid)
                    && parts.next().is_none()
            })
        {
            return Err("PDF page selection requires conversion and a range like 1,3-5.".into());
        }
        add(&mut args, &["--pages", ".", pages, "--"]);
    }
    let relative_output =
        Path::new(".").join(output.file_name().ok_or("Invalid PDF output filename.")?);
    args.push(relative_output.into_os_string());
    Ok(new_step(Engine::Qpdf, args))
}
