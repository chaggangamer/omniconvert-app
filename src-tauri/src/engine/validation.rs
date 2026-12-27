use super::{FileInfo, Kind};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use url::Url;

const IMAGES: &[&str] = &["png", "jpg", "webp", "gif", "bmp", "tiff", "avif", "ico"];
pub(super) const VIDEOS: &[&str] = crate::media::VIDEO_FORMATS;
pub(super) const AUDIO: &[&str] = &["mp3", "wav", "flac", "ogg", "m4a", "opus", "aac", "ac3"];
const SUBTITLES: &[&str] = &["srt", "ass", "vtt"];
const DOCUMENTS: &[&str] = &["pdf", "docx", "odt", "rtf", "txt"];
const SPREADSHEETS: &[&str] = &["xlsx", "ods", "csv", "pdf"];
const EBOOKS: &[&str] = &["epub", "mobi", "azw3", "pdf", "txt"];

pub fn detect(path: &Path) -> Result<FileInfo, String> {
    detect_allow_unknown(path, false)
}

pub fn detect_allow_unknown(path: &Path, allow_unknown: bool) -> Result<FileInfo, String> {
    let path = canonical_file(path)?;
    let hint = normalize(
        path.extension()
            .and_then(|value| value.to_str())
            .unwrap_or_default(),
    );
    let mut signature = Vec::with_capacity(8192);
    File::open(&path)
        .and_then(|file| file.take(8192).read_to_end(&mut signature))
        .map_err(|error| format!("Could not read {}: {error}", path.display()))?;
    let (kind, format) = classify(&signature, hint.as_str())
        .or_else(|| {
            allow_unknown.then_some((
                Kind::Unknown,
                if hint.is_empty() {
                    "unknown"
                } else {
                    hint.as_str()
                },
            ))
        })
        .ok_or_else(|| format!("Unsupported or unrecognized format: {}", path.display()))?;
    let mut formats = match kind {
        Kind::Image => IMAGES.to_vec(),
        Kind::Video => [VIDEOS, AUDIO, SUBTITLES].concat(),
        Kind::Subtitle => SUBTITLES.to_vec(),
        Kind::Audio => AUDIO.to_vec(),
        Kind::Pdf => vec!["pdf"],
        Kind::Document => DOCUMENTS.to_vec(),
        Kind::Spreadsheet => SPREADSHEETS.to_vec(),
        Kind::Ebook => EBOOKS.to_vec(),
        Kind::Archive if format == "zip" => vec!["7z"],
        Kind::Archive | Kind::Unknown => Vec::new(),
    };
    if matches!(kind, Kind::Document | Kind::Spreadsheet) {
        formats.retain(|candidate| *candidate != format);
    }
    Ok(FileInfo {
        name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        path: path.to_string_lossy().into_owned(),
        kind,
        format: format.to_owned(),
        outputs: formats.into_iter().map(str::to_owned).collect(),
    })
}

pub(super) fn canonical_file(path: &Path) -> Result<PathBuf, String> {
    let path = dunce::canonicalize(path)
        .map_err(|error| format!("Could not open {}: {error}", path.display()))?;
    if !path.is_file() {
        return Err(format!("Select a regular file: {}", path.display()));
    }
    Ok(path)
}

pub(super) fn normalize(value: &str) -> String {
    match value.to_ascii_lowercase().as_str() {
        "jpeg" | "jpe" => "jpg".into(),
        "tif" => "tiff".into(),
        "oga" => "ogg".into(),
        "m4v" => "mp4".into(),
        "aif" => "aiff".into(),
        value => value.into(),
    }
}

pub(super) fn classify<'a>(bytes: &[u8], hint: &'a str) -> Option<(Kind, &'a str)> {
    use Kind::*;
    let starts = |signature: &[u8]| bytes.starts_with(signature);
    let matches_at = |start: usize, signature: &[u8]| {
        bytes.get(start..start + signature.len()) == Some(signature)
    };
    if starts(b"\x89PNG\r\n\x1a\n") {
        return Some(if bytes.windows(4).any(|field| field == b"acTL") {
            (Video, "apng")
        } else {
            (Image, "png")
        });
    }
    if starts(b"\xff\xd8\xff") {
        return Some((Image, "jpg"));
    }
    if starts(b"GIF87a") || starts(b"GIF89a") {
        return Some((Image, "gif"));
    }
    if starts(b"BM") && bytes.len() >= 14 {
        return Some((Image, "bmp"));
    }
    if starts(b"II\x2a\0") || starts(b"MM\0\x2a") {
        return Some((Image, "tiff"));
    }
    if starts(b"\0\0\x01\0") {
        return Some((Image, "ico"));
    }
    if starts(b"RIFF") {
        if matches_at(8, b"WEBP") {
            return Some((Image, "webp"));
        }
        if matches_at(8, b"WAVE") {
            return Some((Audio, "wav"));
        }
        if matches_at(8, b"AVI ") {
            return Some((Video, "avi"));
        }
    }
    if matches_at(4, b"ftyp") {
        if matches_at(8, b"avif") || matches_at(8, b"avis") {
            return Some((Image, "avif"));
        }
        if matches_at(8, b"heic") || matches_at(8, b"heix") || matches_at(8, b"mif1") {
            return None;
        }
        if matches_at(8, b"M4A ") || hint == "m4a" {
            return Some((Audio, "m4a"));
        }
        if matches_at(8, b"qt  ") || hint == "mov" {
            return Some((Video, "mov"));
        }
        return Some((
            Video,
            if matches_at(8, b"3gp") || hint == "3gp" {
                "3gp"
            } else {
                "mp4"
            },
        ));
    }
    if starts(b"\x1a\x45\xdf\xa3") {
        let webm = bytes
            .iter()
            .take(256)
            .copied()
            .collect::<Vec<_>>()
            .windows(4)
            .any(|field| field == b"webm");
        return Some((
            Video,
            if webm || hint == "webm" {
                "webm"
            } else {
                "mkv"
            },
        ));
    }
    if starts(b"fLaC") {
        return Some((Audio, "flac"));
    }
    if starts(b"OggS") {
        if bytes.windows(8).any(|field| field == b"OpusHead") {
            return Some((Audio, "opus"));
        }
        if bytes.windows(6).any(|field| field == b"theora") {
            return Some((Video, "ogv"));
        }
        return Some((Audio, "ogg"));
    }
    if starts(b"ID3") {
        return Some((Audio, if hint == "aac" { "aac" } else { "mp3" }));
    }
    if starts(b"FORM") && (matches_at(8, b"AIFF") || matches_at(8, b"AIFC")) {
        return Some((Audio, "aiff"));
    }
    if bytes.len() >= 2 && bytes[0] == 0xff && bytes[1] & 0xe0 == 0xe0 {
        if hint == "aac" && bytes[1] & 0xf6 == 0xf0 {
            return Some((Audio, "aac"));
        }
        if hint == "mp3" && bytes[1] & 0x06 != 0 {
            return Some((Audio, "mp3"));
        }
    }
    if starts(b"\x30\x26\xb2\x75\x8e\x66\xcf\x11") {
        return Some((Video, "wmv"));
    }
    if hint == "m2ts" && bytes.get(4) == Some(&0x47) && bytes.get(196) == Some(&0x47) {
        return Some((Video, "m2ts"));
    }
    if hint == "ac3" && starts(b"\x0b\x77") {
        return Some((Audio, "ac3"));
    }
    if starts(b"FLV\x01") {
        return Some((Video, "flv"));
    }
    if hint == "ts" && bytes.get(188) == Some(&0x47) && starts(b"G") {
        return Some((Video, "ts"));
    }
    if matches!(hint, "mpeg" | "mpg") && starts(b"\0\0\x01") {
        return Some((Video, "mpeg"));
    }
    if hint == "mov" && (matches_at(4, b"moov") || matches_at(4, b"mdat")) {
        return Some((Video, "mov"));
    }
    if starts(b"%PDF-") {
        return Some((Pdf, "pdf"));
    }
    if starts(b"7z\xbc\xaf\x27\x1c") {
        return Some((Archive, "7z"));
    }
    if starts(b"Rar!\x1a\x07") {
        return Some((Archive, "rar"));
    }
    if starts(b"PK\x03\x04") || starts(b"PK\x05\x06") {
        for (mime, kind, format) in [
            (b"application/epub+zip".as_slice(), Ebook, "epub"),
            (
                b"application/vnd.oasis.opendocument.text".as_slice(),
                Document,
                "odt",
            ),
            (
                b"application/vnd.oasis.opendocument.spreadsheet".as_slice(),
                Spreadsheet,
                "ods",
            ),
        ] {
            if matches_at(30, b"mimetype") && matches_at(38, mime) {
                return Some((kind, format));
            }
        }
        return Some(match hint {
            "docx" | "odt" => (Document, hint),
            "xlsx" | "ods" => (Spreadsheet, hint),
            "epub" => (Ebook, hint),
            _ => (Archive, "zip"),
        });
    }
    if starts(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1") {
        return match hint {
            "doc" => Some((Document, hint)),
            "xls" => Some((Spreadsheet, hint)),
            _ => None,
        };
    }
    if starts(b"{\\rtf") {
        return Some((Document, "rtf"));
    }
    if matches_at(60, b"BOOKMOBI") {
        return Some((Ebook, if hint == "azw3" { "azw3" } else { "mobi" }));
    }
    if !bytes.contains(&0) || starts(b"\xff\xfe") || starts(b"\xfe\xff") {
        return match hint {
            "vtt" if starts(b"WEBVTT") || starts(b"\xef\xbb\xbfWEBVTT") => Some((Subtitle, "vtt")),
            "srt" if bytes.windows(3).any(|part| part == b"-->") => Some((Subtitle, "srt")),
            "ass" if bytes.windows(13).any(|part| part == b"[Script Info]") => {
                Some((Subtitle, "ass"))
            }
            "txt" => Some((Document, hint)),
            "csv" | "tsv" => Some((Spreadsheet, hint)),
            "fb2"
                if std::str::from_utf8(bytes)
                    .ok()
                    .is_some_and(|text| text.contains("<FictionBook")) =>
            {
                Some((Ebook, hint))
            }
            _ => None,
        };
    }
    None
}

pub fn validate_youtube_url(input: &str) -> Result<Url, String> {
    let url = Url::parse(input.trim()).map_err(|_| "Enter a valid HTTP or HTTPS YouTube URL.")?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return Err(
            "Enter a standard HTTP or HTTPS YouTube URL without credentials or a custom port."
                .into(),
        );
    }
    let host = url.host_str().unwrap_or_default();
    let main = matches!(
        host,
        "youtube.com" | "www.youtube.com" | "m.youtube.com" | "music.youtube.com"
    );
    let mut video = None;
    let mut list = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "v" if video.is_none() => video = Some(value.into_owned()),
            "list" if list.is_none() => list = Some(value.into_owned()),
            "v" | "list" => {
                return Err("YouTube URL contains a duplicate video or playlist ID.".into())
            }
            _ => {}
        }
    }
    let path = url.path().trim_end_matches('/');
    if host == "youtu.be" {
        video = path.strip_prefix('/').map(str::to_owned);
    } else if main && path != "/watch" && path != "/playlist" {
        video = ["/shorts/", "/live/", "/embed/"]
            .into_iter()
            .find_map(|prefix| path.strip_prefix(prefix).map(str::to_owned));
        if video.is_none() {
            return Err("Use a YouTube video, Short, or playlist URL.".into());
        }
    } else if !main {
        return Err("Use a URL from youtube.com or youtu.be.".into());
    }
    if path == "/playlist" && main {
        video = None;
    }
    let valid_id = |value: &str| {
        value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
    };
    if video
        .as_ref()
        .is_some_and(|value| value.len() != 11 || !valid_id(value))
        || list
            .as_ref()
            .is_some_and(|value| !(2..=128).contains(&value.len()) || !valid_id(value))
        || (video.is_none() && list.is_none())
    {
        return Err("The YouTube URL has an invalid or missing video or playlist ID.".into());
    }
    let mut clean = Url::parse(if video.is_some() {
        "https://www.youtube.com/watch"
    } else {
        "https://www.youtube.com/playlist"
    })
    .expect("constant valid URL");
    if let Some(video) = video {
        clean.query_pairs_mut().append_pair("v", &video);
    }
    if let Some(list) = list {
        clean.query_pairs_mut().append_pair("list", &list);
    }
    Ok(clean)
}
