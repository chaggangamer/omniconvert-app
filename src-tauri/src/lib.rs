pub mod archive;
pub mod cli;
mod config;
pub mod dependencies;
pub mod download;
pub mod drops;
pub mod engine;
pub mod media;
pub mod queue;

#[cfg(feature = "desktop")]
pub mod desktop;

mod process;

#[cfg(test)]
mod test_child;
