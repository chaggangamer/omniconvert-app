use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct Format {
    height: Option<u16>,
    #[serde(default)]
    ext: String,
    #[serde(default)]
    vcodec: String,
    #[serde(default)]
    acodec: String,
    has_drm: Option<bool>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct VideoSelection {
    pub height: u16,
    pub video: String,
    pub audio: Option<String>,
}

impl VideoSelection {
    pub fn selector(&self, container: &str) -> Result<String, String> {
        if !(144..=4320).contains(&self.height)
            || !video_extensions(container).contains(&self.video.as_str())
            || self
                .audio
                .as_deref()
                .is_some_and(|ext| !audio_extensions(container).contains(&ext))
        {
            return Err(
                "The selected video format is invalid. Check the available resolutions again."
                    .into(),
            );
        }
        let height = self.height;
        let video = &self.video;
        Ok(match &self.audio {
            Some(audio) => format!("bv[height={height}][ext={video}]+ba[ext={audio}]"),
            None => format!("b[height={height}][ext={video}]"),
        })
    }
}

#[derive(Serialize)]
pub struct Choice {
    pub container: &'static str,
    pub height: u16,
    #[serde(skip)]
    pub selection: VideoSelection,
}

fn video_extensions(container: &str) -> &'static [&'static str] {
    match container {
        "mp4" => &["mp4"],
        "mkv" => &["webm", "mp4", "mkv"],
        _ => &[],
    }
}

fn audio_extensions(container: &str) -> &'static [&'static str] {
    match container {
        "mp4" => &["m4a", "mp4"],
        "mkv" => &["webm", "m4a", "mp4", "opus"],
        _ => &[],
    }
}

fn video_codec(codec: &str) -> bool {
    ["avc1", "avc3", "av01", "vp8", "vp9", "vp09", "hev1", "hvc1"]
        .iter()
        .any(|prefix| {
            codec == *prefix
                || codec
                    .strip_prefix(prefix)
                    .is_some_and(|suffix| suffix.starts_with('.'))
        })
}

fn audio_codec(codec: &str) -> bool {
    matches!(codec, "opus" | "vorbis" | "aac" | "mp3") || codec.starts_with("mp4a.")
}

pub fn choices(formats: &[Format]) -> Vec<Choice> {
    let mut output = Vec::new();
    for container in ["mp4", "mkv"] {
        let available = |format: &&Format| format.has_drm != Some(true);
        let audio = formats.iter().rev().filter(available).find(|format| {
            format.vcodec == "none"
                && audio_codec(&format.acodec)
                && audio_extensions(container).contains(&format.ext.as_str())
        });
        let mut heights = BTreeMap::new();
        for format in formats.iter().rev().filter(available) {
            let Some(height) = format.height.filter(|height| (144..=4320).contains(height)) else {
                continue;
            };
            if !video_extensions(container).contains(&format.ext.as_str())
                || !video_codec(&format.vcodec)
            {
                continue;
            }
            let audio = match format.acodec.as_str() {
                "none" => match audio {
                    Some(format) => Some(format.ext.clone()),
                    None => continue,
                },
                codec if audio_codec(codec) => None,
                _ => continue,
            };
            heights.entry(height).or_insert_with(|| VideoSelection {
                height,
                video: format.ext.clone(),
                audio,
            });
        }
        output.extend(heights.into_iter().rev().map(|(height, selection)| Choice {
            container,
            height,
            selection,
        }));
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn separates_container_heights_and_requires_audio() {
        let formats = serde_json::from_str::<Vec<Format>>(
            r#"[
            {"height":2160,"ext":"webm","vcodec":"vp9","acodec":"none"},
            {"height":1080,"ext":"mp4","vcodec":"avc1.640028","acodec":"mp4a.40.2"},
            {"height":720,"ext":"mp4","vcodec":"avc1","acodec":"none"},
            {"ext":"webm","vcodec":"none","acodec":"opus"}
        ]"#,
        )
        .unwrap();
        let picks = choices(&formats);
        let pairs: Vec<_> = picks
            .iter()
            .map(|pick| (pick.container, pick.height))
            .collect();
        assert_eq!(
            pairs,
            [("mp4", 1080), ("mkv", 2160), ("mkv", 1080), ("mkv", 720)]
        );
        assert_eq!(
            picks[1].selection.selector("mkv").unwrap(),
            "bv[height=2160][ext=webm]+ba[ext=webm]"
        );
    }
}
