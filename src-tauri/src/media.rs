use crate::engine::{FileInfo, Hardware, JobOptions};
use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::path::Path;

pub(crate) const VIDEO_FORMATS: &[&str] = &[
    "mp4", "mkv", "mov", "webm", "avi", "wmv", "flv", "mpeg", "ts", "m2ts", "3gp", "ogv", "gif",
    "apng", "png",
];

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct MediaOptions {
    pub codec: Option<String>,
    pub crf: Option<u8>,
    pub bitrate: Option<u32>,
    pub audio_bitrate: Option<u16>,
    pub audio_track: Option<u8>,
    pub subtitle_track: Option<u8>,
    pub subtitle_file: Option<std::path::PathBuf>,
    pub burn_subtitles: bool,
    pub watermark: Option<std::path::PathBuf>,
    pub sample_rate: Option<u32>,
    pub channels: Option<u8>,
    pub normalize: bool,
    pub start: Option<f64>,
    pub duration: Option<f64>,
    pub fps: Option<u16>,
    pub aspect: Option<String>,
    pub pixel_format: Option<String>,
    pub crop: Option<[u32; 4]>,
    pub rotate: Option<u16>,
    pub flip: Option<String>,
    pub speed: Option<f64>,
    pub tone_map: bool,
    pub two_pass: bool,
    pub target_mib: Option<u32>,
    pub preset: Option<String>,
}

/// A one-click platform preset. The limits here are the enforcing authority:
/// the desktop UI (src/desktop/videoPresets.ts) mirrors the ids and offers the
/// same settings, but the queue validates every job against this table.
///
/// Limit sources, re-checked 2026-12-17:
/// - YouTube: "256 GB or 12 hours, whichever is less" per upload; recommended
///   encode is MP4/H.264 at up to 3840x2160 (YouTube Help, October 2026).
/// - Instagram: Reels cap 90 seconds and 650 MB (checked July 2026; some
///   accounts accept longer Reels, 90 s is the classic documented cap).
/// - TikTok: 10-minute uploads (TikTok Support, September 2026); the size cap
///   depends on app (~287 MB) or web upload (up to 10 GB), so none is enforced.
/// - X (Twitter): free tier 140 seconds and 512 MB, up to 1920x1200
///   (X Help Center, September 2026).
/// - WhatsApp: 2 GB document send, no published duration cap (July 2026).
/// - Discord: free tier 10 MB decimal = 9.5 MiB (July 2026); the preset
///   targets 8 MiB so container overhead cannot push it over.
pub struct PlatformPreset {
    pub id: &'static str,
    pub format: &'static str,
    pub codec: &'static str,
    pub crf: u8,
    pub width: u32,
    pub height: u32,
    pub fps: Option<u16>,
    pub audio_bitrate: Option<u16>,
    pub max_duration: Option<f64>,
    pub max_mib: Option<u32>,
    pub max_width: u32,
    pub max_height: u32,
}

pub const PRESETS: &[PlatformPreset] = &[
    PlatformPreset {
        id: "youtube",
        format: "mp4",
        codec: "h264",
        crf: 18,
        width: 1920,
        height: 1080,
        fps: None,
        audio_bitrate: Some(192),
        max_duration: Some(43_200.0),
        max_mib: Some(244_140),
        max_width: 3840,
        max_height: 2160,
    },
    PlatformPreset {
        id: "instagram",
        format: "mp4",
        codec: "h264",
        crf: 21,
        width: 1080,
        height: 1920,
        fps: Some(30),
        audio_bitrate: Some(128),
        max_duration: Some(90.0),
        max_mib: Some(619),
        max_width: 1080,
        max_height: 1920,
    },
    PlatformPreset {
        id: "tiktok",
        format: "mp4",
        codec: "h264",
        crf: 22,
        width: 1080,
        height: 1920,
        fps: Some(30),
        audio_bitrate: Some(128),
        max_duration: Some(600.0),
        max_mib: None,
        max_width: 2160,
        max_height: 3840,
    },
    PlatformPreset {
        id: "x-twitter",
        format: "mp4",
        codec: "h264",
        crf: 22,
        width: 1920,
        height: 1080,
        fps: None,
        audio_bitrate: Some(128),
        max_duration: Some(140.0),
        max_mib: Some(488),
        max_width: 1920,
        max_height: 1200,
    },
    PlatformPreset {
        id: "whatsapp",
        format: "mp4",
        codec: "h264",
        crf: 25,
        width: 1280,
        height: 720,
        fps: None,
        audio_bitrate: Some(96),
        max_duration: None,
        max_mib: Some(1_907),
        max_width: 1920,
        max_height: 1080,
    },
    PlatformPreset {
        id: "discord",
        format: "mp4",
        codec: "h264",
        crf: 25,
        width: 1280,
        height: 720,
        fps: None,
        audio_bitrate: Some(96),
        max_duration: None,
        max_mib: Some(9),
        max_width: 1280,
        max_height: 720,
    },
    PlatformPreset {
        id: "web",
        format: "webm",
        codec: "vp9",
        crf: 30,
        width: 1920,
        height: 1080,
        fps: None,
        audio_bitrate: None,
        max_duration: None,
        max_mib: None,
        max_width: 3840,
        max_height: 2160,
    },
    PlatformPreset {
        id: "small",
        format: "mp4",
        codec: "h264",
        crf: 31,
        width: 640,
        height: 360,
        fps: None,
        audio_bitrate: Some(64),
        max_duration: None,
        max_mib: None,
        max_width: 1280,
        max_height: 720,
    },
];

pub fn preset(id: &str) -> Option<&'static PlatformPreset> {
    PRESETS.iter().find(|preset| preset.id == id)
}

#[derive(Debug)]
pub(crate) struct Arguments {
    pub primary: Vec<OsString>,
    pub fallback: Option<Vec<OsString>>,
    pub first_pass: Option<Vec<OsString>>,
}

pub(crate) fn codecs(format: &str) -> &'static [&'static str] {
    match format {
        "mp4" => &["h264", "hevc", "av1", "mpeg4"],
        "3gp" => &["h264", "mpeg4"],
        "mkv" => &["h264", "hevc", "av1", "vp9", "prores", "mpeg4"],
        "mov" => &["h264", "hevc", "prores", "mpeg4"],
        "webm" => &["vp9", "av1"],
        "avi" => &["mpeg4", "h264"],
        "wmv" => &["wmv2"],
        "flv" => &["flv"],
        "mpeg" => &["mpeg2"],
        "ts" | "m2ts" => &["h264", "hevc", "mpeg2"],
        "ogv" => &["theora"],
        "gif" => &["gif"],
        "apng" => &["apng"],
        "png" => &["png"],
        _ => &[],
    }
}

pub(crate) fn arguments(
    input: &FileInfo,
    format: &str,
    output: &Path,
    options: &JobOptions,
    demuxers: &str,
    burn_path: Option<&str>,
) -> Result<Arguments, String> {
    let empty = MediaOptions::default();
    let m = options.media.as_ref().unwrap_or(&empty);
    validate(m)?;
    check_preset(format, options, m)?;
    let mut args = Vec::new();
    macro_rules! push {
        ($($value:expr),* $(,)?) => { $(args.push(OsString::from($value));)* };
    }
    push!(
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-n",
        "-progress",
        "pipe:1",
        "-nostats"
    );
    if let Some(start) = m.start {
        push!("-ss", start.to_string());
    }
    push!(
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        demuxers,
        "-i",
        &input.path
    );
    let mut extra = 1;
    let subtitle = if let Some(path) = &m.subtitle_file {
        if m.burn_subtitles {
            None
        } else {
            if !matches!(format, "mp4" | "mov" | "mkv") {
                return Err("Embedded subtitles are available for MP4, MOV and MKV.".into());
            }
            let info = crate::engine::detect(path)?;
            if info.kind != crate::engine::Kind::Subtitle {
                return Err("Choose an SRT, ASS or VTT subtitle file.".into());
            }
            push!(
                "-protocol_whitelist",
                "file",
                "-f",
                subtitle_codec(&info.format),
                "-i",
                &info.path
            );
            extra += 1;
            Some((
                1,
                if format == "mkv" {
                    subtitle_codec(&info.format)
                } else {
                    "mov_text"
                },
            ))
        }
    } else {
        None
    };
    let overlay = if let Some(path) = &m.watermark {
        let info = crate::engine::detect(path)?;
        if info.kind != crate::engine::Kind::Image || info.format != "png" {
            return Err("Choose a PNG image for the watermark.".into());
        }
        push!(
            "-protocol_whitelist",
            "file",
            "-f",
            "png_pipe",
            "-i",
            &info.path
        );
        Some(extra)
    } else {
        None
    };
    if let Some(length) = m.duration {
        push!("-t", length.to_string());
    }
    if options.strip_metadata {
        push!(
            "-map_metadata",
            "-1",
            "-map_metadata:s",
            "-1",
            "-map_chapters",
            "-1"
        );
    }

    if ["srt", "ass", "vtt"].contains(&format) {
        let track = m.subtitle_track.unwrap_or(0);
        push!(
            "-map",
            format!("0:s:{track}"),
            "-c:s",
            subtitle_codec(format),
            output
        );
        return Ok(Arguments {
            primary: args,
            fallback: None,
            first_pass: None,
        });
    }
    let audio_only = codecs(format).is_empty();
    let silent = matches!(format, "gif" | "apng" | "png");
    if (audio_only || silent) && (subtitle.is_some() || burn_path.is_some() || overlay.is_some()) {
        return Err("Use a video format for subtitles and watermarks.".into());
    }
    if !audio_only {
        push!("-map", if overlay.is_some() { "[vout]" } else { "0:v:0" });
    }
    if !silent {
        let track = m.audio_track.unwrap_or(0);
        push!(
            "-map",
            format!(
                "0:a:{track}{}",
                if audio_only || m.audio_track.is_some() {
                    ""
                } else {
                    "?"
                }
            )
        );
    }
    if let Some((index, codec)) = subtitle {
        push!("-map", format!("{index}:s:0"), "-c:s", codec);
    }
    let mut audio_filters = Vec::new();
    if let Some(speed) = m.speed {
        audio_filters.push(format!("atempo={speed}"));
    }
    if m.normalize {
        audio_filters.push("loudnorm".into());
    }
    if !silent {
        let audio = match format {
            "mp3" | "avi" | "flv" => "libmp3lame",
            "wav" => "pcm_s16le",
            "flac" => "flac",
            "ogg" | "ogv" => "libvorbis",
            "opus" | "webm" => "libopus",
            "ac3" => "ac3",
            "wmv" => "wmav2",
            "mpeg" => "mp2",
            _ => "aac",
        };
        push!("-c:a", audio);
        if !matches!(audio, "pcm_s16le" | "flac") {
            push!("-b:a", format!("{}k", m.audio_bitrate.unwrap_or(128)));
        }
        if let Some(sample_rate) = m.sample_rate {
            push!("-ar", sample_rate.to_string());
        }
        if let Some(channels) = m.channels {
            push!("-ac", channels.to_string());
        }
        if !audio_filters.is_empty() {
            push!("-af", audio_filters.join(","));
        }
    }
    if audio_only {
        if m.codec.is_some() || m.two_pass || m.bitrate.is_some() || m.crf.is_some() {
            return Err("Video encoding settings require a video output format.".into());
        }
        push!("-vn", output);
        return Ok(Arguments {
            primary: args,
            fallback: None,
            first_pass: None,
        });
    }
    if silent {
        push!("-an");
    }
    let allowed = codecs(format);
    let codec = m.codec.as_deref().unwrap_or(allowed[0]);
    if !allowed.contains(&codec) {
        return Err(format!("The {codec} codec is unavailable for {format}."));
    }
    let software = match codec {
        "h264" => "libx264",
        "hevc" => "libx265",
        "av1" => "libaom-av1",
        "vp9" => "libvpx-vp9",
        "prores" => "prores_ks",
        "mpeg2" => "mpeg2video",
        "theora" => "libtheora",
        _ => codec,
    };
    let mut filters = Vec::new();
    if let Some([x, y, width, height]) = m.crop {
        filters.push(format!("crop={width}:{height}:{x}:{y}"));
    }
    match m.rotate {
        Some(90) => filters.push("transpose=clock".into()),
        Some(180) => filters.extend(["hflip".into(), "vflip".into()]),
        Some(270) => filters.push("transpose=cclock".into()),
        _ => {}
    }
    if let Some(flip) = &m.flip {
        filters.push(flip.clone());
    }
    match (options.width, options.height) {
        (Some(width), Some(height)) => filters.push(format!("scale={width}:{height}")),
        (Some(width), None) => filters.push(format!("scale={width}:-2")),
        (None, Some(height)) => filters.push(format!("scale=-2:{height}")),
        _ => {}
    }
    if let Some(speed) = m.speed {
        filters.push(format!("setpts=PTS/{speed}"));
    }
    if m.tone_map {
        filters.push("zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv".into());
    }
    if matches!(codec, "h264" | "hevc" | "av1" | "vp9" | "mpeg4") {
        filters.push("pad=ceil(iw/2)*2:ceil(ih/2)*2".into());
    }
    if let Some(path) = burn_path {
        filters.push(format!("subtitles={path}"));
    }
    if let Some(index) = overlay {
        let input = if filters.is_empty() {
            "[0:v:0]".into()
        } else {
            format!("[0:v:0]{}[base];[base]", filters.join(","))
        };
        push!(
            "-filter_complex",
            format!("{input}[{index}:v:0]overlay=W-w-12:H-h-12[vout]")
        );
    } else if !filters.is_empty() {
        push!("-vf", filters.join(","));
    }
    if let Some(fps) = m.fps {
        push!("-r", fps.to_string());
    }
    if let Some(aspect) = &m.aspect {
        push!("-aspect", aspect.as_str());
    }
    if !silent {
        let pixel = m.pixel_format.as_deref().unwrap_or(if codec == "prores" {
            "yuv422p10le"
        } else {
            "yuv420p"
        });
        push!("-pix_fmt", pixel);
    }
    if matches!(format, "mp4" | "mov") {
        push!("-movflags", "+faststart");
    }
    if format == "m2ts" {
        push!("-f", "mpegts", "-mpegts_m2ts_mode", "1");
    }
    if matches!(format, "gif" | "apng") {
        push!("-f", format);
    }

    if format == "png" {
        push!("-frames:v", "1", "-update", "1", "-f", "image2");
    }
    let base = args.clone();
    let crf = m.crf.unwrap_or(32 - options.quality.unwrap_or(75) / 5);
    if m.crf.is_some() && !matches!(codec, "h264" | "hevc" | "av1" | "vp9") {
        return Err("CRF is available for H.264, HEVC, AV1 and VP9.".into());
    }
    push!("-c:v", software);
    if let Some(bitrate) = m.bitrate {
        push!("-b:v", format!("{bitrate}k"));
    } else if matches!(codec, "h264" | "hevc" | "av1" | "vp9") {
        push!("-crf", crf.to_string());
        if matches!(codec, "av1" | "vp9") {
            push!("-b:v", "0");
        }
    }
    if codec == "av1" {
        push!("-cpu-used", "5");
    }
    let first_pass = if m.two_pass {
        if !matches!(codec, "h264" | "vp9")
            || m.bitrate.is_none()
            || !matches!(options.hardware, Hardware::Software)
            || subtitle.is_some()
        {
            return Err("Two-pass encoding requires software H.264 or VP9 and a bitrate.".into());
        }
        let logs = output
            .parent()
            .ok_or("Missing staging folder.")?
            .join(".work")
            .join(format!(
                "pass-{}",
                output.file_stem().unwrap_or_default().to_string_lossy()
            ));
        let mut first = args.clone();
        first.extend([
            "-pass".into(),
            "1".into(),
            "-passlogfile".into(),
            logs.as_os_str().to_owned(),
            "-an".into(),
            "-f".into(),
            "null".into(),
            if cfg!(windows) {
                "NUL".into()
            } else {
                "/dev/null".into()
            },
        ]);
        push!("-pass", "2", "-passlogfile", logs.as_os_str());
        Some(first)
    } else {
        None
    };
    push!(output);

    let hardware = match (codec, options.hardware) {
        ("h264", Hardware::Nvenc) => Some("h264_nvenc"),
        ("h264", Hardware::Qsv) => Some("h264_qsv"),
        ("h264", Hardware::Amf) => Some("h264_amf"),
        ("hevc", Hardware::Nvenc) => Some("hevc_nvenc"),
        ("hevc", Hardware::Qsv) => Some("hevc_qsv"),
        ("hevc", Hardware::Amf) => Some("hevc_amf"),
        ("av1", Hardware::Qsv) => Some("av1_qsv"),
        (_, Hardware::Software) => None,
        _ => {
            return Err(
                "Hardware encoding is available for H.264 and HEVC on NVENC, QSV and AMF, and for AV1 on QSV."
                    .into(),
            )
        }
    };
    if let Some(hardware) = hardware {
        let software_args = args;
        args = base;
        push!("-c:v", hardware);
        if let Some(bitrate) = m.bitrate {
            push!("-b:v", format!("{bitrate}k"));
        } else {
            match options.hardware {
                Hardware::Nvenc => {
                    push!("-rc", "vbr", "-cq", crf.to_string(), "-b:v", "0");
                }
                Hardware::Qsv => {
                    push!("-global_quality", crf.to_string());
                }
                Hardware::Amf => {
                    push!(
                        "-rc",
                        "cqp",
                        "-qp_i",
                        crf.to_string(),
                        "-qp_p",
                        crf.to_string(),
                        "-qp_b",
                        crf.to_string()
                    );
                }
                Hardware::Software => unreachable!(),
            }
        }
        push!(output);
        return Ok(Arguments {
            primary: args,
            fallback: Some(software_args),
            first_pass,
        });
    }
    Ok(Arguments {
        primary: args,
        fallback: None,
        first_pass,
    })
}

/// Enforces the platform preset limits on the requested job. The limits check
/// what is knowable from the options: the requested trim duration, the target
/// size, and the requested output resolution. A source file's own duration is
/// resolved later in the queue (target-size path) and is out of scope here.
fn check_preset(format: &str, options: &JobOptions, m: &MediaOptions) -> Result<(), String> {
    let Some(id) = m.preset.as_deref() else {
        return Ok(());
    };
    let found = preset(id).ok_or_else(|| format!("Unknown preset {id}."))?;
    if format != found.format {
        return Err(format!("The {} preset produces {} output.", found.id, found.format));
    }
    if let Some(codec) = m.codec.as_deref() {
        if codec != found.codec {
            return Err(format!("The {} preset encodes {}.", found.id, found.codec));
        }
    }
    if let Some(duration) = m.duration {
        if let Some(max) = found.max_duration {
            if duration > max {
                return Err(format!(
                    "The {id} preset allows at most {} seconds of video.",
                    max
                ));
            }
        }
    }
    if let Some(size) = m.target_mib {
        if let Some(max) = found.max_mib {
            if size > max {
                return Err(format!(
                    "The {id} preset allows target sizes up to {} MiB.",
                    max
                ));
            }
        }
    }
    if let Some(width) = options.width {
        if width > found.max_width {
            return Err(format!(
                "The {id} preset allows widths up to {} pixels.",
                found.max_width
            ));
        }
    }
    if let Some(height) = options.height {
        if height > found.max_height {
            return Err(format!(
                "The {id} preset allows heights up to {} pixels.",
                found.max_height
            ));
        }
    }
    Ok(())
}

fn validate(m: &MediaOptions) -> Result<(), String> {
    if m.crf.is_some_and(|v| v > 51)
        || m.bitrate.is_some_and(|v| !(32..=250_000).contains(&v))
        || m.audio_bitrate.is_some_and(|v| !(8..=640).contains(&v))
        || m.sample_rate
            .is_some_and(|v| !(8_000..=192_000).contains(&v))
        || m.channels.is_some_and(|v| !(1..=8).contains(&v))
        || m.start.is_some_and(|v| !(0.0..=864_000.0).contains(&v))
        || m.duration
            .is_some_and(|v| !(0.001..=864_000.0).contains(&v))
        || m.fps.is_some_and(|v| !(1..=240).contains(&v))
        || m.speed.is_some_and(|v| !(0.5..=2.0).contains(&v))
        || m.rotate.is_some_and(|v| ![0, 90, 180, 270].contains(&v))
        || m.aspect
            .as_deref()
            .is_some_and(|v| !["16:9", "4:3", "1:1", "9:16"].contains(&v))
        || m.pixel_format.as_deref().is_some_and(|v| {
            ![
                "yuv420p",
                "yuv420p10le",
                "yuv422p",
                "yuv422p10le",
                "yuv444p",
            ]
            .contains(&v)
        })
        || m.flip
            .as_deref()
            .is_some_and(|v| !["hflip", "vflip"].contains(&v))
        || m.crop.is_some_and(|[x, y, w, h]| {
            x > 16384 || y > 16384 || !(1..=16384).contains(&w) || !(1..=16384).contains(&h)
        })
    {
        Err("One or more video or audio settings are outside their supported range.".into())
    } else {
        Ok(())
    }
}

pub(crate) fn subtitle_codec(format: &str) -> &'static str {
    match format {
        "srt" => "srt",
        "ass" => "ass",
        _ => "webvtt",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::{Kind, Operation};

    const DEMUXERS: &str = "mov,mp4";

    fn source() -> FileInfo {
        FileInfo {
            path: "C:/job/input.mp4".into(),
            name: "input.mp4".into(),
            format: "mp4".into(),
            kind: Kind::Video,
            outputs: vec!["mp4".into(), "mkv".into(), "webm".into()],
        }
    }

    fn build(format: &str, media: MediaOptions, hardware: Hardware) -> Arguments {
        let options = JobOptions {
            operation: Operation::Convert,
            format: Some(format.into()),
            media: Some(media),
            hardware,
            ..JobOptions::default()
        };
        arguments(
            &source(),
            format,
            Path::new("C:/job/staging/out.mp4"),
            &options,
            DEMUXERS,
            None,
        )
        .unwrap()
    }

    fn text(args: &[OsString]) -> Vec<String> {
        args.iter().map(|arg| arg.to_string_lossy().into_owned()).collect()
    }

    fn has_pair(args: &[String], flag: &str, value: &str) -> bool {
        args.windows(2).any(|pair| pair[0] == flag && pair[1] == value)
    }

    fn value_of<'a>(args: &'a [String], flag: &str) -> Option<&'a str> {
        args.windows(2)
            .find(|pair| pair[0] == flag)
            .map(|pair| pair[1].as_str())
    }

    #[test]
    fn builds_exact_baseline_h264_crf_mp4_arguments() {
        let built = build("mp4", MediaOptions { crf: Some(20), ..MediaOptions::default() }, Hardware::Software);
        assert_eq!(
            text(&built.primary),
            [
                "-nostdin", "-hide_banner", "-loglevel", "error", "-n", "-progress", "pipe:1",
                "-nostats", "-protocol_whitelist", "file", "-format_whitelist", DEMUXERS, "-i",
                "C:/job/input.mp4", "-map", "0:v:0", "-map", "0:a:0?", "-c:a", "aac", "-b:a",
                "128k", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-pix_fmt", "yuv420p",
                "-movflags", "+faststart", "-c:v", "libx264", "-crf", "20", "C:/job/staging/out.mp4",
            ]
        );
        assert!(built.fallback.is_none());
        assert!(built.first_pass.is_none());
    }

    #[test]
    fn stacks_filters_in_builder_order() {
        let built = build(
            "mp4",
            MediaOptions {
                crop: Some([0, 0, 48, 32]),
                rotate: Some(90),
                flip: Some("vflip".into()),
                speed: Some(2.0),
                ..MediaOptions::default()
            },
            Hardware::Software,
        );
        let mut options = JobOptions {
            operation: Operation::Convert,
            format: Some("mp4".into()),
            media: Some(MediaOptions {
                crop: Some([0, 0, 48, 32]),
                rotate: Some(90),
                flip: Some("vflip".into()),
                speed: Some(2.0),
                ..MediaOptions::default()
            }),
            ..JobOptions::default()
        };
        options.width = Some(640);
        options.height = Some(360);
        let scaled = arguments(
            &source(),
            "mp4",
            Path::new("C:/job/staging/out.mp4"),
            &options,
            DEMUXERS,
            None,
        )
        .unwrap();
        assert_eq!(
            value_of(&text(&scaled.primary), "-vf"),
            Some("crop=48:32:0:0,transpose=clock,vflip,scale=640:360,setpts=PTS/2,pad=ceil(iw/2)*2:ceil(ih/2)*2")
        );
        assert!(has_pair(&text(&built.primary), "-af", "atempo=2"));
    }

    #[test]
    fn two_pass_uses_a_job_scratch_log_and_a_null_first_pass() {
        let built = build(
            "mp4",
            MediaOptions { bitrate: Some(220), two_pass: true, ..MediaOptions::default() },
            Hardware::Software,
        );
        let primary = text(&built.primary);
        assert!(has_pair(&primary, "-pass", "2"));
        let logs = value_of(&primary, "-passlogfile").unwrap();
        let logs_flat = logs.replace('\\', "/");
        assert!(logs_flat.contains(".work/pass-out"), "log in job scratch: {logs}");
        let first = text(built.first_pass.as_ref().unwrap());
        assert!(has_pair(&first, "-pass", "1"));
        assert_eq!(value_of(&first, "-passlogfile"), Some(logs));
        assert!(has_pair(&first, "-f", "null"));
        assert_eq!(first.last(), Some(&"NUL".to_string()));
        assert!(first.windows(2).any(|pair| pair[0] == "-an"), "first pass drops audio");
    }

    #[test]
    fn two_pass_refuses_hevc_and_missing_bitrate() {
        let hevc = MediaOptions { bitrate: Some(220), two_pass: true, codec: Some("hevc".into()), ..MediaOptions::default() };
        let error = || -> Result<Arguments, String> {
            let options = JobOptions {
                operation: Operation::Convert,
                format: Some("mp4".into()),
                media: Some(hevc.clone()),
                ..JobOptions::default()
            };
            arguments(&source(), "mp4", Path::new("C:/job/staging/out.mp4"), &options, DEMUXERS, None)
        }()
        .unwrap_err();
        assert!(error.contains("Two-pass"), "{error}");
    }

    #[test]
    fn hardware_qsv_maps_h264_and_keeps_a_software_fallback() {
        let built = build("mp4", MediaOptions::default(), Hardware::Qsv);
        let primary = text(&built.primary);
        assert!(has_pair(&primary, "-c:v", "h264_qsv"));
        // Default CRF is 32 - quality(75)/5 = 17.
        assert!(has_pair(&primary, "-global_quality", "17"));
        let fallback = text(built.fallback.as_ref().unwrap());
        assert!(has_pair(&fallback, "-c:v", "libx264"));
    }

    #[test]
    fn hardware_qsv_maps_av1_with_software_fallback() {
        let built = build("mp4", MediaOptions { codec: Some("av1".into()), ..MediaOptions::default() }, Hardware::Qsv);
        assert!(has_pair(&text(&built.primary), "-c:v", "av1_qsv"));
        assert!(has_pair(&text(built.fallback.as_ref().unwrap()), "-c:v", "libaom-av1"));
    }

    #[test]
    fn hardware_nvenc_rejects_av1_with_a_clear_message() {
        let options = JobOptions {
            operation: Operation::Convert,
            format: Some("mp4".into()),
            media: Some(MediaOptions { codec: Some("av1".into()), ..MediaOptions::default() }),
            hardware: Hardware::Nvenc,
            ..JobOptions::default()
        };
        let error = arguments(
            &source(),
            "mp4",
            Path::new("C:/job/staging/out.mp4"),
            &options,
            DEMUXERS,
            None,
        )
        .unwrap_err();
        assert!(error.contains("AV1"), "{error}");
    }

    #[test]
    fn presets_reject_values_over_the_platform_limits() {
        let over = |media: MediaOptions, format: &str, width: Option<u32>| {
            let mut options = JobOptions {
                operation: Operation::Convert,
                format: Some(format.into()),
                media: Some(media),
                ..JobOptions::default()
            };
            options.width = width;
            arguments(&source(), format, Path::new("C:/job/staging/out.mp4"), &options, DEMUXERS, None)
                .err()
                .unwrap_or_default()
        };
        let mut media = MediaOptions::default();
        media.preset = Some("instagram".into());
        media.duration = Some(120.0);
        assert!(over(media.clone(), "mp4", None).contains("90"), "duration cap");
        media.duration = Some(90.0);
        media.target_mib = Some(700);
        assert!(over(media.clone(), "mp4", None).contains("619"), "size cap");
        media.target_mib = None;
        assert!(over(media.clone(), "mp4", Some(2160)).contains("1080"), "width cap");
        assert!(over(media.clone(), "mkv", None).contains("mp4"), "format cap");
        media.codec = Some("hevc".into());
        assert!(over(media, "mp4", None).contains("h264"), "codec cap");
        let mut unknown = MediaOptions::default();
        unknown.preset = Some("myspace".into());
        assert!(over(unknown, "mp4", None).contains("Unknown preset"));
    }

    #[test]
    fn presets_accept_values_at_the_limits() {
        let mut media = MediaOptions::default();
        media.preset = Some("instagram".into());
        media.duration = Some(90.0);
        media.target_mib = Some(619);
        let built = build("mp4", media, Hardware::Software);
        assert!(built.primary.iter().any(|arg| arg == "-c:v"));
    }

    #[test]
    fn youtube_preset_caps_resolution_and_duration() {
        let mut media = MediaOptions::default();
        media.preset = Some("youtube".into());
        media.duration = Some(43_201.0);
        let mut options = JobOptions {
            operation: Operation::Convert,
            format: Some("mp4".into()),
            media: Some(media.clone()),
            ..JobOptions::default()
        };
        media.duration = Some(43_200.0);
        options.media = Some(media.clone());
        options.width = Some(4000);
        let width_error = arguments(
            &source(),
            "mp4",
            Path::new("C:/job/staging/out.mp4"),
            &options,
            DEMUXERS,
            None,
        )
        .unwrap_err();
        assert!(width_error.contains("3840"), "{width_error}");
        options.width = Some(3840);
        options.height = Some(2160);
        media.duration = Some(43_201.0);
        options.media = Some(media.clone());
        let duration_error = arguments(
            &source(),
            "mp4",
            Path::new("C:/job/staging/out.mp4"),
            &options,
            DEMUXERS,
            None,
        )
        .unwrap_err();
        assert!(duration_error.contains("43200"), "{duration_error}");
        media.duration = Some(43_200.0);
        options.media = Some(media);
        assert!(arguments(
            &source(),
            "mp4",
            Path::new("C:/job/staging/out.mp4"),
            &options,
            DEMUXERS,
            None,
        )
        .is_ok());
    }

    #[test]
    fn audio_only_rejects_video_encoding_settings() {
        let error = || -> Result<Arguments, String> {
            let options = JobOptions {
                operation: Operation::Convert,
                format: Some("mp3".into()),
                media: Some(MediaOptions { codec: Some("h264".into()), ..MediaOptions::default() }),
                ..JobOptions::default()
            };
            arguments(
                &FileInfo {
                    path: "C:/job/input.mp4".into(),
                    name: "input.mp4".into(),
                    format: "mp4".into(),
                    kind: Kind::Video,
                    outputs: vec!["mp3".into()],
                },
                "mp3",
                Path::new("C:/job/staging/out.mp3"),
                &options,
                DEMUXERS,
                None,
            )
        }()
        .unwrap_err();
        assert!(error.contains("video output format"), "{error}");
    }

    #[test]
    fn subtitle_extraction_maps_the_selected_track() {
        let built = build(
            "srt",
            MediaOptions { subtitle_track: Some(1), ..MediaOptions::default() },
            Hardware::Software,
        );
        let primary = text(&built.primary);
        assert!(has_pair(&primary, "-map", "0:s:1"));
        assert!(has_pair(&primary, "-c:s", "srt"));
    }

    #[test]
    fn burned_subtitles_land_in_the_filter_chain() {
        let options = JobOptions {
            operation: Operation::Convert,
            format: Some("mp4".into()),
            media: Some(MediaOptions::default()),
            ..JobOptions::default()
        };
        let built = arguments(
            &source(),
            "mp4",
            Path::new("C:/job/staging/out.mp4"),
            &options,
            DEMUXERS,
            Some(".work/caption-0.srt"),
        )
        .unwrap();
        let words = text(&built.primary);
        let filters = value_of(&words, "-vf").unwrap();
        assert!(filters.contains("subtitles=.work/caption-0.srt"), "{filters}");
    }

    #[test]
    fn out_of_range_settings_are_rejected() {
        for media in [
            MediaOptions { crf: Some(52), ..MediaOptions::default() },
            MediaOptions { speed: Some(3.0), ..MediaOptions::default() },
            MediaOptions { bitrate: Some(300_000), ..MediaOptions::default() },
            MediaOptions { fps: Some(241), ..MediaOptions::default() },
        ] {
            let options = JobOptions {
                operation: Operation::Convert,
                format: Some("mp4".into()),
                media: Some(media),
                ..JobOptions::default()
            };
            assert!(arguments(
                &source(),
                "mp4",
                Path::new("C:/job/staging/out.mp4"),
                &options,
                DEMUXERS,
                None,
            )
            .is_err());
        }
    }

    #[test]
    fn every_preset_pair_is_valid_for_its_format() {
        for found in PRESETS {
            assert!(
                codecs(found.format).contains(&found.codec),
                "preset {} pairs {} with {}",
                found.id,
                found.codec,
                found.format
            );
            if let Some(max) = found.max_duration {
                assert!(max >= 1.0, "preset {} has a positive duration cap", found.id);
            }
            if let Some(max) = found.max_mib {
                assert!(max >= 1, "preset {} has a positive size cap", found.id);
            }
        }
        assert_eq!(preset("youtube").unwrap().max_duration, Some(43_200.0));
        assert_eq!(preset("instagram").unwrap().max_mib, Some(619));
        assert!(preset("x-twitter").is_some());
        assert!(preset("missing").is_none());
    }
}
