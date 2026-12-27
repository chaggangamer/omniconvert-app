pub(super) mod archive;
pub(super) mod ffmpeg;
pub(super) mod imagemagick;
pub(super) mod libreoffice;
pub(super) mod qpdf;
pub(super) mod yt_dlp;

use super::{Engine, Step};
use std::ffi::OsString;

pub(super) fn new_step(engine: Engine, args: impl IntoIterator<Item = OsString>) -> Step {
    Step {
        engine,
        args: args.into_iter().collect(),
        cwd: None,
        expected: None,
        fallback: None,
        first_pass: None,
    }
}

pub(super) fn add(args: &mut Vec<OsString>, values: &[&str]) {
    args.extend(values.iter().map(OsString::from));
}
