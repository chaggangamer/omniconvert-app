use std::cell::Cell;
use std::collections::{BTreeSet, HashMap};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use zip::ZipArchive;

const MAX_ENTRIES: usize = 10_000;
const MAX_DIRECTORY_BYTES: u64 = 8 * 1024 * 1024;
const MAX_ENTRY_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_EXTRACTED_BYTES: u64 = 4 * MAX_ENTRY_BYTES;
const MAX_TRAILER_BYTES: u64 = 22 + u16::MAX as u64;
const END_SIGNATURE: &[u8] = b"PK\x05\x06";

/// Extract a bounded ZIP into a fresh child of the job's private staging directory.
pub fn extract_zip(input: &Path, scratch: &Path, cancelled: &AtomicBool) -> Result<(), String> {
    check_cancelled(cancelled)?;
    let mut file = File::open(input).map_err(io_error)?;
    let directory = ZipDirectory::read(&mut file)?;
    let metadata_only = Cell::new(true);
    let count = directory.entries;
    let start = directory.start;
    let mut archive = ZipArchive::new(ZipSource {
        file,
        directory,
        metadata_only: &metadata_only,
    })
    .map_err(zip_error)?;
    if archive.len() != count || archive.offset() != 0 || archive.central_directory_start() != start
    {
        return Err("The ZIP has conflicting or duplicate entries.".into());
    }
    metadata_only.set(false);

    let mut directories = BTreeSet::new();
    let mut paths = HashMap::new();
    let mut files = Vec::new();
    let mut total = 0u64;
    for index in 0..count {
        check_cancelled(cancelled)?;
        let entry = archive.by_index_raw(index).map_err(zip_error)?;
        let is_dir = entry.is_dir();
        let expected_type = if is_dir { 0o040000 } else { 0o100000 };
        let kind = entry.unix_mode().unwrap_or_default() & 0o170000;
        if entry.encrypted() || (kind != 0 && kind != expected_type) {
            return Err("The ZIP contains an encrypted entry, link or special file.".into());
        }
        if !matches!(
            entry.compression(),
            zip::CompressionMethod::Stored | zip::CompressionMethod::Deflated
        ) {
            return Err("ZIP repacking supports stored and deflated entries.".into());
        }
        let size = entry.size();
        total = total
            .checked_add(size)
            .ok_or("ZIP size exceeds the extraction limit.")?;
        if size > MAX_ENTRY_BYTES
            || entry.compressed_size() > MAX_ENTRY_BYTES
            || total > MAX_EXTRACTED_BYTES
        {
            return Err(
                "ZIP repacking is limited to 1 GiB per entry and 4 GiB of extracted data.".into(),
            );
        }
        if is_dir && size != 0 {
            return Err("The ZIP has a directory entry containing file data.".into());
        }
        // zip 9 returns the entry name as a Result: a mismatch between the
        // local header and the central directory is an error, not a silent
        // choice (RUSTSEC-2026-0548).
        let name = entry.name().map_err(zip_error)?;
        let name = name.strip_suffix('/').unwrap_or(&name);
        let components: Vec<_> = name.split('/').collect();
        if components.len() > 32 || name.encode_utf16().count() > 1_024 {
            return Err("The ZIP has an entry path that is too long or deeply nested.".into());
        }
        let mut relative = PathBuf::new();
        let mut folded = String::new();
        for (depth, component) in components.iter().enumerate() {
            if !windows_safe_name(component) {
                return Err("The ZIP contains an unsafe path.".into());
            }
            relative.push(component);
            folded.extend(component.chars().flat_map(char::to_uppercase));
            folded.push('/');
            let directory = is_dir || depth + 1 < components.len();
            if let Some((previous, previous_dir)) = paths.get(&folded) {
                if !directory || !previous_dir || previous != &relative {
                    return Err("The ZIP has conflicting file or directory names.".into());
                }
            } else {
                if paths.len() >= MAX_ENTRIES {
                    return Err("The ZIP creates more than 10,000 paths.".into());
                }
                paths.insert(folded.clone(), (relative.clone(), directory));
                if directory {
                    directories.insert(relative.clone());
                }
            }
        }
        if !is_dir {
            files.push((index, relative, size));
        }
    }

    fs::create_dir(scratch).map_err(io_error)?;
    for directory in directories {
        check_cancelled(cancelled)?;
        // A fresh create also rejects filesystem-specific aliases and case collisions.
        fs::create_dir(scratch.join(directory)).map_err(io_error)?;
    }
    let mut buffer = vec![0; 64 * 1024];
    for (index, relative, size) in files {
        check_cancelled(cancelled)?;
        let mut entry = archive.by_index(index).map_err(zip_error)?;
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(scratch.join(relative))
            .map_err(io_error)?;
        let mut remaining = size;
        loop {
            check_cancelled(cancelled)?;
            let read = entry.read(&mut buffer).map_err(io_error)?;
            if read == 0 {
                if remaining != 0 {
                    return Err("A ZIP entry expanded to a different size than declared.".into());
                }
                break;
            }
            remaining = remaining
                .checked_sub(read as u64)
                .ok_or("A ZIP entry expanded beyond its declared size.")?;
            output.write_all(&buffer[..read]).map_err(io_error)?;
        }
    }
    Ok(())
}

pub(crate) fn windows_safe_name(name: &str) -> bool {
    if name.is_empty()
        || name.encode_utf16().count() > 255
        || name.ends_with(['.', ' '])
        || name
            .chars()
            .any(|ch| ch.is_control() || "<>:\"/\\|?*".contains(ch))
    {
        return false;
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    !matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CLOCK$" | "CONIN$" | "CONOUT$"
    ) && !["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(prefix).is_some_and(|suffix| {
            matches!(
                suffix,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    })
}

struct ZipDirectory {
    start: u64,
    bytes: Vec<u8>,
    entries: usize,
}

impl ZipDirectory {
    fn read(file: &mut File) -> Result<Self, String> {
        let mut signature = [0; 4];
        file.read_exact(&mut signature).map_err(io_error)?;
        if &signature != b"PK\x03\x04" {
            return Err("The archive must start with a ZIP file entry.".into());
        }
        let file_size = file.seek(SeekFrom::End(0)).map_err(io_error)?;
        let trailer_start = file_size.saturating_sub(MAX_TRAILER_BYTES);
        file.seek(SeekFrom::Start(trailer_start))
            .map_err(io_error)?;
        let mut trailer = vec![0; (file_size - trailer_start) as usize];
        file.read_exact(&mut trailer).map_err(io_error)?;
        let end = trailer
            .windows(4)
            .rposition(|bytes| bytes == END_SIGNATURE)
            .filter(|position| trailer.len() - position >= 22)
            .ok_or("Missing ZIP central directory.")?;
        let record = &trailer[end..];
        let field = |index| u16::from_le_bytes([record[index], record[index + 1]]);
        let field32 = |index| {
            u32::from_le_bytes([
                record[index],
                record[index + 1],
                record[index + 2],
                record[index + 3],
            ]) as u64
        };
        let entries = usize::from(field(10));
        let directory_size = field32(12);
        let directory_start = field32(16);
        let directory_end = trailer_start + end as u64;
        if field(4) != 0
            || field(6) != 0
            || field(8) != field(10)
            || directory_start == u64::from(u32::MAX)
            || directory_size + directory_start != directory_end
            || record.len() != 22 + usize::from(field(20))
        {
            return Err("The archive must be a standard, single-volume ZIP (ZIP64 and embedded ZIPs are unsupported).".into());
        }
        if entries == 0
            || entries > MAX_ENTRIES
            || directory_size > MAX_DIRECTORY_BYTES
            || directory_size < (entries * 46) as u64
        {
            return Err(
                "ZIP repacking requires 1–10,000 entries and at most 8 MiB of directory metadata."
                    .into(),
            );
        }
        file.seek(SeekFrom::Start(directory_start))
            .map_err(io_error)?;
        let mut bytes = vec![0; (file_size - directory_start) as usize];
        file.read_exact(&mut bytes).map_err(io_error)?;
        // Leave a single trailer candidate visible to the ZIP parser.
        if bytes
            .windows(4)
            .enumerate()
            .any(|(offset, bytes)| offset as u64 != directory_size && bytes == END_SIGNATURE)
        {
            return Err("The ZIP contains ambiguous directory records.".into());
        }
        Ok(Self {
            start: directory_start,
            bytes,
            entries,
        })
    }
}

struct ZipSource<'a> {
    file: File,
    directory: ZipDirectory,
    metadata_only: &'a Cell<bool>,
}

impl Read for ZipSource<'_> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if !self.metadata_only.get() {
            return self.file.read(buffer);
        }
        // Constrain the parser to the preflighted directory. Read the original member data
        // only once the ZIP structure and resource limits have been checked.
        let offset = self.file.stream_position()?;
        let count = if offset < self.directory.start {
            let count = (self.directory.start - offset).min(buffer.len() as u64) as usize;
            buffer[..count].fill(0);
            count
        } else {
            let offset = (offset - self.directory.start) as usize;
            let bytes = self.directory.bytes.get(offset..).unwrap_or_default();
            let count = bytes.len().min(buffer.len());
            buffer[..count].copy_from_slice(&bytes[..count]);
            count
        };
        self.file.seek(SeekFrom::Current(count as i64))?;
        Ok(count)
    }
}

impl Seek for ZipSource<'_> {
    fn seek(&mut self, position: SeekFrom) -> io::Result<u64> {
        let position = self.file.seek(position)?;
        if self.metadata_only.get()
            && position < self.directory.start.saturating_sub(MAX_TRAILER_BYTES)
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "ZIP metadata extends outside its directory",
            ));
        }
        Ok(position)
    }
}

fn check_cancelled(cancelled: &AtomicBool) -> Result<(), String> {
    if cancelled.load(Ordering::Acquire) {
        return Err("Cancelled".into());
    }
    Ok(())
}

fn io_error(error: io::Error) -> String {
    format!("Could not stage ZIP contents: {error}")
}

fn zip_error(error: zip::result::ZipError) -> String {
    format!("Could not read ZIP: {error}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn zip_file(root: &Path, files: &[(&str, &[u8])]) -> PathBuf {
        let path = root.join("source.zip");
        let mut zip = ZipWriter::new(File::create(&path).unwrap());
        for (name, content) in files {
            zip.start_file(
                *name,
                SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated),
            )
            .unwrap();
            zip.write_all(content).unwrap();
        }
        zip.finish().unwrap();
        path
    }

    #[test]
    fn stages_nested_files_without_overwrite() {
        let root = tempfile::tempdir().unwrap();
        let source = zip_file(
            root.path(),
            &[("docs/file.txt", b"fixture"), ("docs/other.txt", b"")],
        );
        let scratch = root.path().join("stage");
        let cancelled = AtomicBool::new(false);
        extract_zip(&source, &scratch, &cancelled).unwrap();
        assert_eq!(fs::read(scratch.join("docs/file.txt")).unwrap(), b"fixture");
        assert_eq!(fs::read(scratch.join("docs/other.txt")).unwrap(), b"");
        assert!(extract_zip(&source, &scratch, &cancelled).is_err());
    }

    #[test]
    fn rejects_traversal_devices_and_name_collisions() {
        let root = tempfile::tempdir().unwrap();
        let scratch = root.path().join("stage");
        for entries in [
            vec![("../escape", b"".as_slice())],
            vec![("nested/COM¹.txt", b"".as_slice())],
            vec![("deep/note.txt:stream", b"".as_slice())],
            vec![("Root/a", b"".as_slice()), ("root/b", b"".as_slice())],
            vec![("files", b"".as_slice()), ("files/a", b"".as_slice())],
        ] {
            let source = zip_file(root.path(), &entries);
            assert!(extract_zip(&source, &scratch, &AtomicBool::new(false)).is_err());
            assert!(!scratch.exists());
        }
    }

    #[test]
    fn rejects_links_without_creating_the_workspace() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("link.zip");
        let mut zip = ZipWriter::new(File::create(&source).unwrap());
        zip.add_symlink("shortcut", "../outside", SimpleFileOptions::default())
            .unwrap();
        zip.finish().unwrap();
        let scratch = root.path().join("stage");
        assert!(extract_zip(&source, &scratch, &AtomicBool::new(false)).is_err());
        assert!(!scratch.exists());
    }
}
