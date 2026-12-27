// Stores the paths of files dropped onto the window. The paths are recorded
// by the native drop event inside Rust; JavaScript only ever sees opaque ids
// with name, size and type, and can read bounded chunks through commands.
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

/// Browser-side tools read at most this many bytes of one dropped file;
/// bigger jobs belong in the desktop queue.
pub const MAX_READ_BYTES: u64 = 64 * 1024 * 1024;
/// One chunk handed over IPC at a time.
pub const CHUNK_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Clone, Serialize)]
pub struct DroppedEntry {
    pub id: u64,
    pub name: String,
    pub size: u64,
    #[serde(rename = "type")]
    pub mime: String,
}

struct DroppedPath {
    path: PathBuf,
    name: String,
    size: u64,
    mime: String,
}

#[derive(Default)]
pub struct DroppedStore {
    next_id: AtomicU64,
    entries: Mutex<HashMap<u64, DroppedPath>>,
}

impl DroppedStore {
    pub fn new() -> Self {
        Self::default()
    }

    /// Record one path from a native drop event; returns the public entry.
    pub fn record(&self, path: PathBuf) -> Result<DroppedEntry, String> {
        let metadata = std::fs::metadata(&path)
            .map_err(|error| format!("{}: {error}", path.display()))?;
        if !metadata.is_file() {
            return Err(format!("{} is not a regular file", path.display()));
        }
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| "dropped".into());
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let entry = DroppedEntry {
            id,
            name: name.clone(),
            size: metadata.len(),
            mime: crate::desktop::mime_for(&name),
        };
        self.entries.lock().expect("dropped store").insert(
            id,
            DroppedPath { path, name, size: entry.size, mime: entry.mime.clone() },
        );
        Ok(entry)
    }

    /// The entry for an id — rejected unless the id came from a native drop.
    pub fn get(&self, id: u64) -> Result<(PathBuf, String, u64), String> {
        self.entries
            .lock()
            .expect("dropped store")
            .get(&id)
            .map(|dropped| (dropped.path.clone(), dropped.name.clone(), dropped.size))
            .ok_or_else(|| format!("unknown dropped-file id {id}"))
    }

    pub fn list(&self) -> Vec<DroppedEntry> {
        let guard = self.entries.lock().expect("dropped store");
        let mut entries: Vec<(u64, &DroppedPath)> =
            guard.iter().map(|(id, dropped)| (*id, dropped)).collect();
        entries.sort_by_key(|(id, _)| *id);
        entries
            .into_iter()
            .map(|(id, dropped)| DroppedEntry {
                id,
                name: dropped.name.clone(),
                size: dropped.size,
                mime: dropped.mime.clone(),
            })
            .collect()
    }

    /// Forget entries (called when the shell clears its drop list).
    pub fn forget(&self, ids: &[u64]) {
        let mut entries = self.entries.lock().expect("dropped store");
        for id in ids {
            entries.remove(id);
        }
    }
}

/// One bounded chunk of a dropped file. `id` must come from a native drop,
/// and the total per file is capped so multi-GB files never cross IPC.
pub fn read_chunk(
    store: &DroppedStore,
    id: u64,
    offset: u64,
    length: u64,
) -> Result<Vec<u8>, String> {
    read_chunk_capped(store, id, offset, length, MAX_READ_BYTES)
}

/// Same read with an injectable cap, so tests can use a small limit.
pub fn read_chunk_capped(
    store: &DroppedStore,
    id: u64,
    offset: u64,
    length: u64,
    cap: u64,
) -> Result<Vec<u8>, String> {
    let (path, _name, size) = store.get(id)?;
    if size > cap {
        return Err(format!(
            "This file is about {size} bytes. Browser tools read at most {cap} bytes; use the desktop app for bigger files."
        ));
    }
    if offset >= size {
        return Ok(Vec::new());
    }
    if offset % CHUNK_BYTES != 0 {
        return Err("offset must be a multiple of the chunk size".into());
    }
    let length = length.min(CHUNK_BYTES).min(size - offset);
    let mut handle = std::fs::File::open(&path).map_err(|error| format!("{error}"))?;
    use std::io::{Read, Seek, SeekFrom};
    handle
        .seek(SeekFrom::Start(offset))
        .map_err(|error| format!("{error}"))?;
    let mut chunk = vec![0u8; length as usize];
    handle
        .read_exact(&mut chunk)
        .map_err(|error| format!("{error}"))?;
    Ok(chunk)
}

/// The path for native-engine jobs, resolved inside Rust only. No command
/// returns it: JavaScript holds opaque ids and nothing else. The native
/// queue will call this itself when it learns to accept dropped ids.
pub fn take_path(store: &DroppedStore, id: u64) -> Result<PathBuf, String> {
    let (path, _name, size) = store.get(id)?;
    if size > MAX_READ_BYTES {
        return Err(format!(
            "This file is about {size} bytes, past the browser cap; the desktop queue handles it directly."
        ));
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(name: &str, contents: &[u8]) -> PathBuf {
        let path = std::env::temp_dir().join(format!("omniconvert-drop-test-{name}"));
        std::fs::write(&path, contents).expect("write temp file");
        path
    }

    #[test]
    fn recorded_paths_get_ids_and_unknown_ids_are_rejected() {
        let store = DroppedStore::new();
        let error = read_chunk(&store, 7, 0, 10).unwrap_err();
        assert!(error.contains("unknown dropped-file id 7"), "{error}");
        let path = temp_file("known.txt", b"hello");
        let entry = store.record(path.clone()).expect("record");
        assert_eq!(entry.name, "omniconvert-drop-test-known.txt");
        assert_eq!(entry.size, 5);
        assert!(entry.mime.starts_with("text/"));
        let (stored, name, size) = store.get(entry.id).expect("get");
        assert_eq!(stored, path);
        assert_eq!((name.as_str(), size), ("omniconvert-drop-test-known.txt", 5u64));
        store.forget(&[entry.id]);
        assert!(store.get(entry.id).is_err(), "forgotten ids are rejected");
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn a_path_not_seen_in_a_drop_is_never_readable() {
        let store = DroppedStore::new();
        let secret = temp_file("secret.txt", b"secret");
        // Nobody recorded it: any id must fail.
        for id in 0..3 {
            assert!(store.get(id).is_err());
        }
        assert!(take_path(&store, 0).is_err());
        std::fs::remove_file(secret).ok();
    }

    #[test]
    fn chunks_are_bounded_and_read_the_right_bytes() {
        let store = DroppedStore::new();
        let contents: Vec<u8> = (0..100u32).map(|index| (index * 7 % 251) as u8).collect();
        let path = temp_file("chunked.bin", &contents);
        let entry = store.record(path.clone()).expect("record");
        let first = read_chunk(&store, entry.id, 0, CHUNK_BYTES).expect("first chunk");
        assert_eq!(first.len(), (CHUNK_BYTES as usize).min(100));
        assert_eq!(first, contents[..first.len()]);
        let second = read_chunk(&store, entry.id, CHUNK_BYTES, CHUNK_BYTES).expect("second chunk");
        assert_eq!(second, contents[first.len()..first.len() + second.len()]);
        // Misaligned offsets are refused, so callers keep to the chunk grid.
        assert!(read_chunk(&store, entry.id, 7, 10).is_err());
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn files_past_the_cap_are_refused_with_a_pointer_to_the_desktop() {
        let store = DroppedStore::new();
        let contents = [0u8; 9 * 1024]; // 9 KiB
        let path = temp_file("capped.bin", &contents);
        let entry = store.record(path.clone()).expect("record");
        let error = read_chunk_capped(&store, entry.id, 0, CHUNK_BYTES, 4 * 1024).unwrap_err();
        assert!(error.contains("Browser tools read at most"), "{error}");
        assert!(error.contains("desktop"), "{error}");
        // Under the cap it reads fine.
        assert!(read_chunk_capped(&store, entry.id, 0, CHUNK_BYTES, 16 * 1024).is_ok());
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn dropped_entries_carry_only_id_name_size_and_mime() {
        let store = DroppedStore::new();
        let path = temp_file("shaped.txt", b"shape");
        let entry = store.record(path.clone()).expect("record");
        let json = serde_json::to_value(&entry).expect("serialize entry");
        let object = json.as_object().expect("entry serializes to an object");
        let mut keys: Vec<&str> = object.keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(keys, ["id", "name", "size", "type"]);
        assert!(object["name"].is_string() && object["type"].is_string());
        assert!(object["id"].is_number() && object["size"].is_number());
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn nothing_the_drop_commands_return_contains_a_filesystem_path() {
        let store = DroppedStore::new();
        let path = temp_file("secret-location.txt", b"secret");
        store.record(path.clone()).expect("record");
        let leaked = path.to_string_lossy().to_string();
        // dropped_list: the only command that describes entries.
        let listed = serde_json::to_string(&store.list()).expect("serialize list");
        assert!(!listed.contains(&leaked), "the path crossed the IPC boundary: {listed}");
        // The file name alone is public by design ({id,name,size,mime}); a
        // backslash would betray a directory even without the full path.
        assert!(!listed.contains('\\'), "directory separator in {listed}");
        // dropped_read: bytes only, a JSON number array, never text.
        let entry = store.list()[0].clone();
        let chunk = read_chunk(&store, entry.id, 0, CHUNK_BYTES).expect("read chunk");
        let chunk_json = serde_json::to_string(&chunk).expect("serialize chunk");
        assert!(
            serde_json::from_str::<Vec<u8>>(&chunk_json).is_ok(),
            "chunks must be plain byte arrays: {chunk_json}"
        );
        assert!(!chunk_json.contains(&leaked), "a chunk carried the path");
        std::fs::remove_file(path).ok();
    }
}
