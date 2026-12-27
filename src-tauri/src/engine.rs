use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::path::PathBuf;

mod args;
mod planning;
mod validation;

pub use args::{ffmpeg::probe_media_step, yt_dlp::download_probe_step};
pub use planning::{conversion_capabilities, plan, ConversionCapabilities};
pub use validation::{detect, detect_allow_unknown, validate_youtube_url};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Engine {
    Ffmpeg,
    Ffprobe,
    #[serde(rename = "imagemagick")]
    Magick,
    #[serde(rename = "libreoffice")]
    LibreOffice,
    Qpdf,
    #[serde(rename = "7zip")]
    SevenZip,
    Calibre,
    YtDlp,
    Deno,
    YtDlpEjs,
}

impl Engine {
    pub const fn id(self) -> &'static str {
        match self {
            Self::Ffmpeg => "ffmpeg",
            Self::Ffprobe => "ffprobe",
            Self::Magick => "imagemagick",
            Self::LibreOffice => "libreoffice",
            Self::Qpdf => "qpdf",
            Self::SevenZip => "7zip",
            Self::Calibre => "calibre",
            Self::YtDlp => "yt-dlp",
            Self::Deno => "deno",
            Self::YtDlpEjs => "yt-dlp-ejs",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Kind {
    Image,
    Video,
    Audio,
    Subtitle,
    Pdf,
    Document,
    Spreadsheet,
    Ebook,
    Archive,
    Unknown,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub path: String,
    pub name: String,
    pub format: String,
    pub kind: Kind,
    pub outputs: Vec<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Operation {
    #[default]
    Convert,
    Compress,
    Resize,
    StripMetadata,
    PdfMerge,
    PdfSplit,
    VideoConcat,
    Archive,
    DownloadVideo,
    DownloadAudio,
    DownloadThumbnail,
    DownloadSubtitle,
}

impl Operation {
    pub const fn is_download(self) -> bool {
        matches!(
            self,
            Self::DownloadVideo
                | Self::DownloadAudio
                | Self::DownloadThumbnail
                | Self::DownloadSubtitle
        )
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Hardware {
    #[default]
    Software,
    Nvenc,
    Qsv,
    Amf,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct JobOptions {
    pub operation: Operation,
    pub format: Option<String>,
    pub quality: Option<u8>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub strip_metadata: bool,
    pub dpi: Option<u16>,
    pub pdf_pages: Option<String>,
    pub naming_template: Option<String>,
    pub media: Option<crate::media::MediaOptions>,
    pub hardware: Hardware,
    pub url: Option<String>,
    pub playlist: bool,
    pub resolution: Option<u16>,
    pub video_selection: Option<crate::download::VideoSelection>,
    pub subtitle_language: Option<String>,
}

#[derive(Debug)]
pub struct Step {
    pub engine: Engine,
    pub args: Vec<OsString>,
    pub cwd: Option<PathBuf>,
    pub expected: Option<PathBuf>,
    pub fallback: Option<Vec<OsString>>,
    pub first_pass: Option<Vec<OsString>>,
}

#[cfg(test)]
mod tests {
    use super::planning::{output_format, safe_stem, unique_name};
    use super::validation::classify;
    use super::*;
    use std::path::Path;
    use std::sync::atomic::AtomicBool;

    #[test]
    fn reports_the_actual_default_for_compression() {
        let file = FileInfo {
            path: "sample.mpg".into(),
            name: "sample.mpg".into(),
            format: "input-only".into(),
            kind: Kind::Video,
            outputs: vec!["mp4".into(), "mkv".into()],
        };
        let options = JobOptions {
            operation: Operation::Compress,
            ..JobOptions::default()
        };
        let planned = output_format(&file, &options).unwrap();
        let capability = conversion_capabilities(&[file], Operation::Compress).unwrap();
        assert_eq!(capability.defaults, [planned]);
        assert_eq!(capability.defaults, ["mp4"]);
    }

    #[test]
    fn uses_signatures_and_does_not_treat_playlists_as_media() {
        assert_eq!(
            classify(b"\x89PNG\r\n\x1a\n", "jpg"),
            Some((Kind::Image, "png"))
        );
        assert_eq!(
            classify(b"#EXTM3U\nhttps://example.test/video", "mp4"),
            None
        );
        assert_eq!(classify(b"ffconcat version 1.0", "mp4"), None);
        assert_eq!(
            classify(b"BM pretend zip contents", "zip"),
            Some((Kind::Image, "bmp"))
        );
    }

    #[test]
    fn restricts_downloader_to_canonical_youtube_urls() {
        let valid = validate_youtube_url("http://youtu.be/dQw4w9WgXcQ?t=4&list=PL_test").unwrap();
        assert_eq!(
            valid.as_str(),
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL_test"
        );
        for input in [
            "ftp://youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtube.com@localhost/watch?v=dQw4w9WgXcQ",
            "https://youtube.com.localhost/watch?v=dQw4w9WgXcQ",
            "https://youtube.com/redirect?q=localhost",
            "https://youtube.com:8080/watch?v=dQw4w9WgXcQ",
            "https://youtu.be/../../file",
            "https://youtu.be/%2F12345678",
        ] {
            assert!(validate_youtube_url(input).is_err(), "{input}");
        }
    }

    #[test]
    fn sanitizes_output_stems_and_deduplicates_case_insensitively() {
        assert_eq!(safe_stem(Path::new("NUL.pdf")), "_NUL");
        assert_eq!(safe_stem(Path::new("test[1]%.pdf")), "test_1__");
        let mut names = std::collections::HashSet::new();
        assert_eq!(unique_name("File", "png", &mut names), "File");
        assert_eq!(unique_name("file", "png", &mut names), "file-2");
    }

    #[test]
    fn emits_validated_yt_dlp_arguments() {
        for (format, selector) in [
            ("mp4", "bv[height=2160][ext=mp4]+ba[ext=m4a]"),
            ("mkv", "bv[height=2160][ext=webm]+ba[ext=webm]"),
        ] {
            let options = JobOptions {
                operation: Operation::DownloadVideo,
                format: Some(format.into()),
                resolution: Some(2160),
                video_selection: Some(crate::download::VideoSelection {
                    height: 2160,
                    video: if format == "mp4" {
                        "mp4".into()
                    } else {
                        "webm".into()
                    },
                    audio: Some(if format == "mp4" {
                        "m4a".into()
                    } else {
                        "webm".into()
                    }),
                }),
                url: Some("https://youtu.be/dQw4w9WgXcQ".into()),
                ..JobOptions::default()
            };
            let step = plan(&[], &options, Path::new("output"), &AtomicBool::new(false))
                .unwrap()
                .remove(0);
            assert_eq!(step.engine, Engine::YtDlp);
            for (flag, value) in [
                ("-f", selector),
                ("--merge-output-format", format),
                ("--remux-video", format),
            ] {
                assert!(step
                    .args
                    .windows(2)
                    .any(|pair| pair[0] == flag && pair[1] == value));
            }
            assert_eq!(step.args[step.args.len() - 2], "--");
        }
    }

    fn image_args(format: &str, quality: Option<u8>) -> Vec<String> {
        let dir = std::env::temp_dir().join(format!(
            "omni-image-args-{}-{format}-{}",
            std::process::id(),
            quality.map_or(0, u32::from)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let source = dir.join("source.png");
        std::fs::write(&source, b"\x89PNG\r\n\x1a\n").unwrap();
        let options = JobOptions {
            operation: Operation::Convert,
            format: Some(format.into()),
            quality,
            ..JobOptions::default()
        };
        let steps = plan(&[source], &options, &dir, &AtomicBool::new(false)).unwrap();
        let args = steps[0]
            .args
            .iter()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect();
        std::fs::remove_dir_all(&dir).ok();
        args
    }

    fn has_pair(args: &[String], flag: &str, value: &str) -> bool {
        args.windows(2).any(|pair| pair[0] == flag && pair[1] == value)
    }

    #[test]
    fn png_output_is_always_compressed_and_other_formats_use_quality_only_when_given() {
        let png = image_args("png", None);
        assert!(has_pair(&png, "-define", "png:compression-level=9"));
        assert!(!png.iter().any(|arg| arg == "-quality"));
        let jpeg = image_args("jpeg", Some(60));
        assert!(has_pair(&jpeg, "-quality", "60"));
        assert!(!jpeg.iter().any(|arg| arg.contains("png:compression")));
        let gif = image_args("gif", None);
        assert!(!gif.iter().any(|arg| arg == "-quality"));
        assert!(!gif.iter().any(|arg| arg == "-define"));
    }
}
