use super::{check_cancelled, file_error, message, JobEntry, Status};
use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Publication {
    path: PathBuf,
    identity: (u64, u64),
}

pub(super) fn publish(
    stage: &Path,
    output: &Path,
    download: bool,
    cancelled: &AtomicBool,
    mut record: impl FnMut(Publication) -> Result<(), String>,
) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    for item in fs::read_dir(stage).map_err(message)? {
        let entry = item.map_err(message)?;
        if entry.file_name() == ".work" || entry.file_name() == ".owner" {
            continue;
        }
        if !entry.file_type().map_err(message)?.is_file() || !safe_output_name(&entry.file_name()) {
            return Err("The engine generated an unsafe output path.".into());
        }
        let path = entry.path();
        if download {
            validate_download(&path)?;
        }
        files.push(path);
    }
    if files.is_empty() {
        return Err("The engine reported success but produced no files.".into());
    }
    files.sort_unstable();
    let mut published = Vec::new();
    for source in files {
        check_cancelled(cancelled)?;
        published.push(publish_one(&source, output, cancelled, &mut record)?);
    }
    Ok(published)
}

fn validate_download(path: &Path) -> Result<(), String> {
    let incomplete = path
        .file_name()
        .and_then(OsStr::to_str)
        .is_some_and(|name| {
            name.ends_with(".part")
                || name.ends_with(".ytdl")
                || name.rsplit_once(".part-Frag").is_some_and(|(_, fragment)| {
                    !fragment.is_empty() && fragment.bytes().all(|byte| byte.is_ascii_digit())
                })
        });
    if incomplete || fs::metadata(path).map_err(file_error)?.len() == 0 {
        return Err("The download is incomplete. Check your connection and retry.".into());
    }
    if is_html(path)? {
        return Err(
            "A download returned a web page. Check for a network sign-in page and retry.".into(),
        );
    }
    Ok(())
}

fn is_html(path: &Path) -> Result<bool, String> {
    let mut prefix = Vec::new();
    fs::File::open(path)
        .and_then(|file| file.take(4096).read_to_end(&mut prefix))
        .map_err(message)?;
    let prefix = prefix
        .strip_prefix(b"\xef\xbb\xbf")
        .unwrap_or(&prefix)
        .trim_ascii_start();
    Ok([b"<!doctype html".as_slice(), b"<html", b"<head", b"<body"]
        .iter()
        .any(|tag| {
            prefix
                .get(..tag.len())
                .is_some_and(|start| start.eq_ignore_ascii_case(tag))
        }))
}

fn safe_output_name(name: &OsStr) -> bool {
    name.to_str().is_some_and(crate::archive::windows_safe_name)
}

pub(super) fn count_outputs(stage: &Path) -> Result<usize, String> {
    let mut count = 0;
    for item in fs::read_dir(stage).map_err(message)? {
        let item = item.map_err(message)?;
        if item.file_type().map_err(message)?.is_file() {
            count += 1;
        }
    }
    Ok(count)
}

fn publish_one(
    source: &Path,
    output: &Path,
    cancelled: &AtomicBool,
    record: &mut impl FnMut(Publication) -> Result<(), String>,
) -> Result<PathBuf, String> {
    let name = source.file_name().ok_or("Missing output file name.")?;
    let stem = source.file_stem().ok_or("Missing output file stem.")?;
    let identity = file_identity(source).map_err(message)?;
    #[allow(deprecated)]
    let mut temp = tempfile::TempPath::from_path(source);
    for index in 0..10_000 {
        check_cancelled(cancelled)?;
        let candidate = if index == 0 {
            output.join(name)
        } else {
            let mut name = stem.to_os_string();
            name.push(format!(" ({index})"));
            if let Some(extension) = source.extension() {
                name.push(".");
                name.push(extension);
            }
            output.join(name)
        };
        if candidate.exists() {
            continue;
        }
        record(Publication {
            path: candidate.clone(),
            identity,
        })?;
        match temp.persist_noclobber(&candidate) {
            Ok(()) => return Ok(candidate),
            Err(error) if error.error.kind() == io::ErrorKind::AlreadyExists => temp = error.path,
            Err(error) => return Err(file_error(error.error)),
        }
    }
    Err("Too many files share the requested output name.".into())
}

pub(super) fn recover(entry: &mut JobEntry) -> Result<(), String> {
    let Some(stage) = &entry.stage else {
        return Ok(());
    };
    let output = entry
        .request
        .output_dir
        .as_deref()
        .ok_or("Missing output directory.")?;
    if !stage
        .file_name()
        .and_then(OsStr::to_str)
        .is_some_and(|name| name.starts_with(".omniconvert-"))
    {
        return Err("The saved staging path is outside the output folder.".into());
    }
    let stage_exists = match output_parent(stage, output)? {
        OutputParent::Missing => false,
        OutputParent::Outside => {
            return Err("The saved staging path is outside the output folder.".into());
        }
        OutputParent::Matches => match fs::symlink_metadata(stage) {
            Ok(metadata) if metadata.is_dir() => {
                let owner = fs::read_to_string(stage.join(".owner")).map_err(message)?;
                if owner != entry.view.id {
                    return Err("The staging folder belongs to another job.".into());
                }
                true
            }
            Ok(_) => return Err("The saved staging path is not a directory.".into()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => false,
            Err(error) => return Err(message(error)),
        },
    };
    if entry.view.status != Status::Completed {
        for item in &entry.publications {
            match output_parent(&item.path, output)? {
                OutputParent::Matches => {}
                OutputParent::Missing => continue,
                OutputParent::Outside => {
                    return Err("A saved output path is outside the output folder.".into());
                }
            }
            match file_identity(&item.path) {
                Ok(identity) if identity == item.identity => {
                    fs::remove_file(&item.path).map_err(message)?
                }
                Ok(_) => {}
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(message(error)),
            }
        }
    }
    if stage_exists {
        fs::remove_dir_all(stage).map_err(message)?;
    }
    entry.publications.clear();
    entry.stage = None;
    Ok(())
}

enum OutputParent {
    Matches,
    Missing,
    Outside,
}

fn output_parent(path: &Path, output: &Path) -> Result<OutputParent, String> {
    let Some(parent) = path.parent() else {
        return Ok(OutputParent::Outside);
    };
    if parent == output {
        return Ok(OutputParent::Matches);
    }
    // Persisted Windows paths can name the same folder with or without a verbatim prefix.
    let parent = match dunce::canonicalize(parent) {
        Ok(parent) => parent,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(OutputParent::Missing),
        Err(error) => return Err(message(error)),
    };
    match dunce::canonicalize(output) {
        Ok(output) if parent == output => Ok(OutputParent::Matches),
        Ok(_) => Ok(OutputParent::Outside),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(OutputParent::Outside),
        Err(error) => Err(message(error)),
    }
}

#[cfg(unix)]
fn file_identity(path: &Path) -> io::Result<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    let metadata = fs::symlink_metadata(path)?;
    Ok((metadata.dev(), metadata.ino()))
}

#[cfg(windows)]
fn file_identity(path: &Path) -> io::Result<(u64, u64)> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
    };
    let metadata = fs::symlink_metadata(path)?;
    if !metadata.is_file() {
        return Err(io::Error::other(
            "The saved output is no longer a regular file.",
        ));
    }
    let file = fs::File::open(path)?;
    let mut info = std::mem::MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::uninit();
    // The handle is borrowed from the open file and the API initializes the structure on success.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), info.as_mut_ptr()) } == 0 {
        return Err(io::Error::last_os_error());
    }
    let info = unsafe { info.assume_init() };
    Ok((
        u64::from(info.dwVolumeSerialNumber),
        u64::from(info.nFileIndexHigh) << 32 | u64::from(info.nFileIndexLow),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::queue::Queue;

    #[test]
    fn recovers_recorded_stage_and_rolls_back_only_owned_output() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        let output = root.path().join("output");
        fs::create_dir_all(&data).unwrap();
        fs::create_dir_all(&output).unwrap();
        let canonical_output = dunce::canonicalize(&output).unwrap();
        let saved_output = if output == canonical_output {
            let nested = output.join("nested");
            fs::create_dir(&nested).unwrap();
            nested.join("..")
        } else {
            output.clone()
        };
        assert_ne!(saved_output, canonical_output);
        let stage = canonical_output.join(".omniconvert-test");
        fs::create_dir(&stage).unwrap();
        fs::write(stage.join(".owner"), "1").unwrap();
        let published = canonical_output.join("owned.pdf");
        let unrelated = canonical_output.join("unrelated.pdf");
        fs::write(&published, b"partial job").unwrap();
        fs::write(&unrelated, b"keep").unwrap();
        let owned = file_identity(&published).unwrap();
        let state = serde_json::json!({
            "settings": {"outputDir": output, "theme": "system"}, "next_id": 2,
            "jobs": [{
                "request": {"inputs": [], "options": {}, "outputDir": saved_output},
                "view": {"id":"1", "label":"PDF", "operation":"convert", "status":"running", "outputs":[], "createdAt":0},
                "stage": stage,
                "publications": [
                    {"path": published, "identity": owned},
                    {"path": unrelated, "identity": owned}
                ]
            }]
        });
        fs::write(data.join("state.json"), state.to_string()).unwrap();
        let queue = Queue::start(data, output).unwrap();
        queue.shutdown();
        assert_eq!(queue.jobs()[0].status, Status::Failed);
        assert!(!stage.exists());
        assert!(!published.exists());
        assert_eq!(fs::read(unrelated).unwrap(), b"keep");
    }

    #[test]
    fn recovers_when_the_output_folder_was_removed() {
        let root = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(root.path()).unwrap();
        let output = root.join("output");
        let alias = root.join("alias");
        fs::create_dir(&alias).unwrap();
        let saved_output = alias.join("..").join("output");
        let mut job: JobEntry = serde_json::from_value(serde_json::json!({
            "request": {"inputs": [], "options": {}, "outputDir": saved_output},
            "view": {"id": "1", "label": "PDF", "operation": "convert", "status": "failed", "outputs": [], "createdAt": 0},
            "stage": output.join(".omniconvert-test"),
            "publications": [{"path": output.join("output.pdf"), "identity": [1, 1]}]
        })).unwrap();

        recover(&mut job).unwrap();
        assert!(job.stage.is_none());
        assert!(job.publications.is_empty());
        assert!(!output.exists());
    }

    #[test]
    fn rejects_a_staging_path_in_a_different_output_folder() {
        let output = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let stage = other.path().join(".omniconvert-test");
        let path = output.path().to_owned();
        assert!(matches!(
            output_parent(&stage, &path).unwrap(),
            OutputParent::Outside
        ));
        output.close().unwrap();
        assert!(matches!(
            output_parent(&stage, &path).unwrap(),
            OutputParent::Outside
        ));
    }

    #[test]
    fn publishes_without_overwriting_and_rejects_device_paths() {
        let output = tempfile::tempdir().unwrap();
        let stage = tempfile::tempdir_in(output.path()).unwrap();
        fs::write(output.path().join("track.mp3"), "original").unwrap();
        fs::write(stage.path().join("track.mp3"), "converted").unwrap();
        let published = publish(
            stage.path(),
            output.path(),
            false,
            &AtomicBool::new(false),
            |_| Ok(()),
        )
        .unwrap();
        assert_eq!(published[0], output.path().join("track (1).mp3"));
        assert_eq!(
            fs::read(output.path().join("track.mp3")).unwrap(),
            b"original"
        );
        assert_eq!(fs::read(&published[0]).unwrap(), b"converted");
        for name in ["a:b.mp3", "COM¹.zip", "nul.txt", "hello."] {
            assert!(!safe_output_name(OsStr::new(name)));
        }
    }

    #[test]
    fn rejects_partial_downloads_before_publishing_any_files() {
        let stage = tempfile::tempdir().unwrap();
        let output = tempfile::tempdir().unwrap();
        fs::write(stage.path().join("ready.vtt"), b"WEBVTT\n").unwrap();
        for (name, contents) in [
            ("video.mp4.part", b"partial".as_slice()),
            ("video.mp4.ytdl", b"state"),
            ("video.mp4.part-Frag1", b"fragment"),
            ("empty.mp4", b""),
        ] {
            let partial = stage.path().join(name);
            fs::write(&partial, contents).unwrap();
            let error = publish(
                stage.path(),
                output.path(),
                true,
                &AtomicBool::new(false),
                |_| panic!("partial download reached publication"),
            )
            .unwrap_err();
            assert!(error.contains("download is incomplete"));
            fs::remove_file(partial).unwrap();
        }
        assert_eq!(fs::read_dir(output.path()).unwrap().count(), 0);
    }

    #[test]
    fn rejects_a_portal_page_before_publishing_any_download() {
        let output = tempfile::tempdir().unwrap();
        let stage = tempfile::tempdir().unwrap();
        fs::write(stage.path().join("01.vtt"), b"WEBVTT\n").unwrap();
        let portal = stage.path().join("02.mp4");
        fs::write(
            &portal,
            b"\xef\xbb\xbf  \n<!DOCTYPE HTML><html>Sign in</html>",
        )
        .unwrap();
        let cancelled = AtomicBool::new(false);
        let error = publish(stage.path(), output.path(), true, &cancelled, |_| {
            panic!("publication started before validating the whole download")
        })
        .unwrap_err();
        assert!(error.contains("network sign-in page"));
        assert_eq!(fs::read_dir(output.path()).unwrap().count(), 0);

        fs::remove_file(portal).unwrap();
        assert_eq!(
            publish(stage.path(), output.path(), true, &cancelled, |_| Ok(())).unwrap(),
            [output.path().join("01.vtt")]
        );
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlink_outputs() {
        let output = tempfile::tempdir().unwrap();
        let stage = tempfile::tempdir_in(output.path()).unwrap();
        let target = output.path().join("original.txt");
        fs::write(&target, b"original").unwrap();
        std::os::unix::fs::symlink(target, stage.path().join("file.txt")).unwrap();
        assert!(publish(
            stage.path(),
            output.path(),
            false,
            &AtomicBool::new(false),
            |_| Ok(())
        )
        .is_err());
    }
}
