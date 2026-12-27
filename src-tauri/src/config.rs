use std::time::Duration;

// Twenty seconds gives slow connections time before a stalled socket is dropped.
pub const YOUTUBE_SOCKET_TIMEOUT: Duration = Duration::from_secs(20);

// Three retries give brief interruptions room to clear within the probe deadline.
pub const YOUTUBE_RETRIES: u8 = 3;

// Allow three full socket waits plus five seconds for startup and pipe draining.
pub const YOUTUBE_PROBE_DEADLINE: Duration = Duration::from_secs(65);
