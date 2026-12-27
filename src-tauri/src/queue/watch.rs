use super::{message, output_directory, JobRequest, Queue, WatchRule};
use crate::engine::{self, JobOptions};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::thread;
use std::time::{Duration, SystemTime};

type Fingerprint = (u64, SystemTime);

/// A file must look the same for this many scans in a row (about a second)
/// before it is queued. One quiet scan is not enough: a slow copy can pause
/// for a moment and the file would be converted half written.
const STABLE_SCANS: u8 = 3;

/// Returns the new (stable count, done, ready to queue) for one file.
fn settle(
    prior: Option<&(Fingerprint, u8, bool)>,
    fingerprint: Fingerprint,
    first_scan: bool,
) -> (u8, bool, bool) {
    match prior {
        Some((previous, stable, was_done)) if *previous == fingerprint => {
            let stable = stable.saturating_add(1);
            (stable, *was_done, !*was_done && stable >= STABLE_SCANS)
        }
        _ => (0, first_scan, false),
    }
}

impl Queue {
    pub fn watch_rule(&self) -> Option<WatchRule> {
        self.lock().data.watch.clone()
    }

    pub fn save_watch(&self, rule: Option<WatchRule>) -> Result<Option<WatchRule>, String> {
        let rule = rule
            .map(|mut rule| -> Result<_, String> {
                if !rule.folder.is_absolute() || !rule.folder.is_dir() {
                    return Err("Choose an existing watch folder.".into());
                }
                rule.folder = dunce::canonicalize(&rule.folder).map_err(message)?;
                rule.output = output_directory(&rule.output)?;
                if rule.output.starts_with(&rule.folder) || rule.folder.starts_with(&rule.output) {
                    return Err("Choose separate watch and output folders.".into());
                }
                rule.format = rule.format.trim().to_ascii_lowercase();
                if rule.format.is_empty()
                    || rule.format.len() > 8
                    || !rule.format.bytes().all(|byte| byte.is_ascii_alphanumeric())
                {
                    return Err("Enter a format such as png, mp4 or pdf.".into());
                }
                Ok(rule)
            })
            .transpose()?;
        let mut state = self.lock();
        let old = std::mem::replace(&mut state.data.watch, rule.clone());
        if let Err(error) = self.persist(&state.data) {
            state.data.watch = old;
            return Err(error);
        }
        Ok(rule)
    }

    pub(super) fn watch(&self) {
        let mut previous: Option<WatchRule> = None;
        let mut seen = HashMap::<PathBuf, (Fingerprint, u8, bool)>::new();
        while !self.stop.load(Ordering::Acquire) {
            let rule = self.watch_rule();
            let first_scan = previous != rule;
            if first_scan {
                seen.clear();
                previous = rule.clone();
            }
            if let Some(rule) = rule {
                if let Ok(entries) = fs::read_dir(&rule.folder) {
                    let mut current = HashMap::new();
                    for entry in entries.take(4096).flatten() {
                        if !entry.file_type().is_ok_and(|kind| kind.is_file()) {
                            continue;
                        }
                        let Ok(metadata) = entry.metadata() else {
                            continue;
                        };
                        let Ok(modified) = metadata.modified() else {
                            continue;
                        };
                        let key = entry.path();
                        let fingerprint = (metadata.len(), modified);
                        let (stable, mut done, ready) =
                            settle(seen.get(&key), fingerprint, first_scan);
                        if ready {
                            let supported = engine::detect(&key)
                                .is_ok_and(|item| item.outputs.contains(&rule.format));
                            done = !supported
                                || self
                                    .enqueue(JobRequest {
                                        inputs: vec![key.clone()],
                                        options: JobOptions {
                                            format: Some(rule.format.clone()),
                                            ..JobOptions::default()
                                        },
                                        output_dir: Some(rule.output.clone()),
                                    })
                                    .is_ok();
                        }
                        current.insert(key, (fingerprint, stable, done));
                    }
                    seen = current;
                }
            }
            thread::sleep(Duration::from_millis(350));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(size: u64) -> Fingerprint {
        (size, SystemTime::UNIX_EPOCH)
    }

    #[test]
    fn a_file_is_queued_only_after_it_stays_the_same_for_several_scans() {
        let mut state = settle(None, at(10), false);
        assert_eq!(state, (0, false, false));
        let mut scans = 0;
        while !state.2 {
            state = settle(Some(&(at(10), state.0, state.1)), at(10), false);
            scans += 1;
            assert!(scans <= 10, "file was never ready");
        }
        assert_eq!(scans, STABLE_SCANS as usize);
        assert!(scans >= 3, "one quiet scan must not be enough");
    }

    #[test]
    fn a_file_that_keeps_growing_is_never_ready() {
        let mut state = settle(None, at(1), false);
        let mut prior = (at(1), state.0, state.1);
        for size in 2..50 {
            state = settle(Some(&prior), at(size), false);
            assert!(!state.2);
            prior = (at(size), state.0, state.1);
        }
    }

    #[test]
    fn a_pause_in_growth_restarts_the_count() {
        let first = settle(None, at(5), false);
        let second = settle(Some(&(at(5), first.0, first.1)), at(5), false);
        let grown = settle(Some(&(at(5), second.0, second.1)), at(9), false);
        assert_eq!(grown, (0, false, false));
    }

    #[test]
    fn files_present_when_watching_starts_and_finished_files_are_not_queued() {
        let existing = settle(None, at(3), true);
        assert_eq!(existing, (0, true, false));
        let mut prior = (at(3), existing.0, existing.1);
        for _ in 0..10 {
            let next = settle(Some(&prior), at(3), true);
            assert!(!next.2);
            prior = (at(3), next.0, next.1);
        }
    }
}
