use super::{add, new_step};
use crate::engine::planning::{stage_copy, CONCAT_FORMATS};
use crate::engine::validation::AUDIO;
use crate::engine::{detect, Engine, FileInfo, Hardware, JobOptions, Kind, Operation, Step};
use std::fs;
use std::path::Path;
use std::sync::atomic::AtomicBool;

const DEMUXERS: &str = "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts,asf,flv,mp3,wav,flac,ogg,aac,aiff,ape,ac3,gif,apng";

pub fn probe_media_step(path: &Path) -> Result<Step, String> {
    let item = detect(path)?;
    if !matches!(item.kind, Kind::Video | Kind::Audio) {
        return Err("A media file is required.".into());
    }
    let mut args = Vec::new();
    add(
        &mut args,
        &[
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            DEMUXERS,
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            "-i",
        ],
    );
    args.push(item.path.into());
    Ok(new_step(Engine::Ffprobe, args))
}

pub(in crate::engine) fn plan_av(
    item: &FileInfo,
    format: &str,
    output: &Path,
    options: &JobOptions,
    burn_path: Option<&str>,
) -> Result<Step, String> {
    if !matches!(
        options.operation,
        Operation::Convert | Operation::Compress | Operation::StripMetadata
    ) {
        return Err("Select conversion, compression, or metadata removal for media files.".into());
    }
    if options.operation != Operation::StripMetadata
        && (options.media.is_some()
            || !matches!(options.hardware, Hardware::Software)
            || !matches!(
                format,
                "mp4"
                    | "mkv"
                    | "mov"
                    | "webm"
                    | "avi"
                    | "mp3"
                    | "wav"
                    | "flac"
                    | "ogg"
                    | "m4a"
                    | "opus"
                    | "aac"
            ))
    {
        let planned = crate::media::arguments(item, format, output, options, DEMUXERS, burn_path)?;
        let mut step = new_step(Engine::Ffmpeg, planned.primary);
        step.fallback = planned.fallback;
        step.first_pass = planned.first_pass;
        return Ok(step);
    }
    let mut args = Vec::new();
    add(
        &mut args,
        &[
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-n",
            "-progress",
            "pipe:1",
            "-nostats",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            DEMUXERS,
            "-i",
            &item.path,
        ],
    );
    if options.strip_metadata || options.operation == Operation::StripMetadata {
        add(
            &mut args,
            &[
                "-map_metadata",
                "-1",
                "-map_metadata:s",
                "-1",
                "-map_chapters",
                "-1",
            ],
        );
    }
    if options.operation == Operation::StripMetadata {
        add(&mut args, &["-map", "0", "-c", "copy"]);
    } else {
        let quality = u32::from(options.quality.unwrap_or(
            if options.operation == Operation::Compress {
                65
            } else {
                80
            },
        ));
        if AUDIO.contains(&format) {
            let encoder = match format {
                "mp3" => "libmp3lame",
                "wav" => "pcm_s16le",
                "flac" => "flac",
                "ogg" => "libvorbis",
                "opus" => "libopus",
                _ => "aac",
            };
            add(&mut args, &["-map", "0:a:0", "-vn", "-c:a", encoder]);
            if !matches!(format, "wav" | "flac") {
                add(&mut args, &["-b:a", &format!("{}k", 48 + quality * 2)]);
            }
        } else {
            add(&mut args, &["-map", "0:v:0", "-map", "0:a:0?"]);
            let crf = (38 - quality * 25 / 100).to_string();
            match format {
                "webm" => {
                    if !matches!(options.hardware, Hardware::Software) {
                        return Err(
                            "Hardware encoding is available for H.264 MP4, MKV, and MOV output."
                                .into(),
                        );
                    }
                    add(
                        &mut args,
                        &[
                            "-c:v",
                            "libvpx-vp9",
                            "-b:v",
                            "0",
                            "-crf",
                            &crf,
                            "-c:a",
                            "libopus",
                            "-b:a",
                            "128k",
                        ],
                    );
                }
                "avi" => {
                    if !matches!(options.hardware, Hardware::Software) {
                        return Err(
                            "Hardware encoding is available for H.264 MP4, MKV, and MOV output."
                                .into(),
                        );
                    }
                    add(
                        &mut args,
                        &[
                            "-c:v",
                            "mpeg4",
                            "-q:v",
                            &(20 - quality * 18 / 100).to_string(),
                            "-c:a",
                            "libmp3lame",
                            "-b:a",
                            "128k",
                        ],
                    );
                }
                _ => {
                    match options.hardware {
                        Hardware::Software => add(
                            &mut args,
                            &["-c:v", "libx264", "-preset", "medium", "-crf", &crf],
                        ),
                        Hardware::Nvenc => add(
                            &mut args,
                            &[
                                "-c:v",
                                "h264_nvenc",
                                "-preset",
                                "p5",
                                "-rc",
                                "vbr",
                                "-cq",
                                &crf,
                                "-b:v",
                                "0",
                            ],
                        ),
                        Hardware::Qsv => {
                            add(&mut args, &["-c:v", "h264_qsv", "-global_quality", &crf])
                        }
                        Hardware::Amf => add(
                            &mut args,
                            &[
                                "-c:v", "h264_amf", "-rc", "cqp", "-qp_i", &crf, "-qp_p", &crf,
                                "-qp_b", &crf,
                            ],
                        ),
                    }
                    add(
                        &mut args,
                        &[
                            "-pix_fmt",
                            "yuv420p",
                            "-vf",
                            "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                            "-c:a",
                            "aac",
                            "-b:a",
                            "128k",
                        ],
                    );
                    if matches!(format, "mp4" | "mov") {
                        add(&mut args, &["-movflags", "+faststart"]);
                    }
                }
            }
        }
    }
    args.push(output.as_os_str().to_owned());
    Ok(new_step(Engine::Ffmpeg, args))
}

pub(in crate::engine) fn plan_concat(
    items: &[FileInfo],
    stage: &Path,
    cancelled: &AtomicBool,
) -> Result<Step, String> {
    let first = items
        .first()
        .ok_or("Choose at least two matching video files.")?;
    if items.len() < 2
        || !CONCAT_FORMATS.contains(&first.format.as_str())
        || !items
            .iter()
            .all(|item| item.kind == Kind::Video && item.format == first.format)
    {
        return Err(
            "Choose two or more matching MP4, MKV, MOV or WebM clips with the same stream layout."
                .into(),
        );
    }
    let directory = stage.join(".work/concat");
    fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    let mut listing = String::from("ffconcat version 1.0\n");
    for (index, item) in items.iter().enumerate() {
        let name = format!("clip-{index}.{}", item.format);
        stage_copy(Path::new(&item.path), &directory.join(&name), cancelled)?;
        listing.push_str(&format!("file {name}\n"));
    }
    let list = directory.join("clips.ffconcat");
    fs::write(&list, listing).map_err(|error| error.to_string())?;
    let output = stage.join(format!("joined.{}", first.format));
    let mut args = Vec::new();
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
            "concat",
            "-safe",
            "1",
            "-i",
        ],
    );
    args.push(list.into_os_string());
    add(&mut args, &["-map", "0", "-c", "copy"]);
    args.push(output.as_os_str().to_owned());
    let mut step = new_step(Engine::Ffmpeg, args);
    step.expected = Some(output);
    Ok(step)
}
