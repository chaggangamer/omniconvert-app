use omniconvert::dependencies;
use omniconvert::engine::{JobOptions, Operation};
use omniconvert::queue::{JobRequest, JobView, Queue, Status};
use std::ffi::OsStr;
use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use tempfile::TempDir;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

struct Fixture {
    queue: Arc<Queue>,
    dir: TempDir,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let outputs = dir.path().join("outputs");
        fs::create_dir(&outputs).unwrap();
        let queue = Queue::start(dir.path().join("app data"), outputs).unwrap();
        Self { queue, dir }
    }

    fn input(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.dir.path().join(name);
        fs::write(&path, bytes).unwrap();
        path
    }

    fn run(&self, inputs: Vec<PathBuf>, options: JobOptions) -> Vec<PathBuf> {
        let job = self
            .queue
            .enqueue(JobRequest {
                inputs,
                options,
                output_dir: None,
            })
            .unwrap();
        let finished = wait_for_job(&self.queue, &job.id);
        assert_eq!(
            finished.status,
            Status::Completed,
            "{} failed: {:?}",
            finished.label,
            finished.error
        );
        assert_eq!(finished.progress, Some(100.0));
        finished.outputs
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        self.queue.shutdown();
    }
}

fn wait_for_job(queue: &Queue, id: &str) -> JobView {
    let deadline = Instant::now() + Duration::from_secs(60);
    loop {
        let job = queue.jobs().into_iter().find(|job| job.id == id).unwrap();
        if !matches!(job.status, Status::Queued | Status::Running) {
            return job;
        }
        assert!(Instant::now() < deadline, "Job {id} did not finish");
        thread::sleep(Duration::from_millis(40));
    }
}

fn pcm_wave() -> Vec<u8> {
    let sample_rate = 8_000_u32;
    let samples = [0_u8; 1_600];
    let length = samples.len() as u32;
    let mut wav = Vec::new();
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(length + 36).to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16_u32.to_le_bytes());
    wav.extend_from_slice(&1_u16.to_le_bytes());
    wav.extend_from_slice(&1_u16.to_le_bytes());
    wav.extend_from_slice(&sample_rate.to_le_bytes());
    wav.extend_from_slice(&(sample_rate * 2).to_le_bytes());
    wav.extend_from_slice(&2_u16.to_le_bytes());
    wav.extend_from_slice(&16_u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&length.to_le_bytes());
    wav.extend_from_slice(&samples);
    wav
}

#[test]
#[ignore = "requires FFmpeg and FFprobe"]
fn ffmpeg_converts_pcm_wave_without_overwriting_an_existing_output() {
    let fixture = Fixture::new();
    let wav = pcm_wave();
    let source = fixture.input("audio sample.wav", &wav);
    let existing_output = fixture.dir.path().join("outputs/audio sample.flac");
    fs::write(&existing_output, b"existing output").unwrap();
    let outputs = fixture.run(
        vec![source.clone()],
        JobOptions {
            operation: Operation::Convert,
            format: Some("flac".into()),
            ..JobOptions::default()
        },
    );
    assert_eq!(outputs.len(), 1);
    assert_eq!(outputs[0].extension(), Some(OsStr::new("flac")));
    assert!(fs::read(&outputs[0]).unwrap().starts_with(b"fLaC"));
    assert_eq!(fs::read(&source).unwrap(), wav);
    assert_eq!(fs::read(&existing_output).unwrap(), b"existing output");
}

fn one_page_pdf() -> Vec<u8> {
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Contents 4 0 R >>",
        "<< /Length 0 >>\nstream\nendstream",
    ];
    let mut pdf = b"%PDF-1.4\n".to_vec();
    let mut offsets = Vec::new();
    for (index, object) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        write!(pdf, "{} 0 obj\n{object}\nendobj\n", index + 1).unwrap();
    }
    let xref = pdf.len();
    let count = objects.len() + 1;
    write!(pdf, "xref\n0 {count}\n0000000000 65535 f \n").unwrap();
    for offset in offsets {
        writeln!(pdf, "{offset:010} 00000 n ").unwrap();
    }
    write!(
        pdf,
        "trailer\n<< /Root 1 0 R /Size {count} >>\nstartxref\n{xref}\n%%EOF\n"
    )
    .unwrap();
    pdf
}

fn assert_pdf(path: &Path) {
    assert_eq!(path.extension(), Some(OsStr::new("pdf")));
    assert!(fs::read(path).unwrap().starts_with(b"%PDF-"));
}

#[test]
#[ignore = "requires QPDF"]
fn qpdf_merges_two_pdfs_and_splits_the_result() {
    let fixture = Fixture::new();
    let bytes = one_page_pdf();
    let first = fixture.input("first page.pdf", &bytes);
    let second = fixture.input("second page.pdf", &bytes);
    let merged = fixture.run(
        vec![first.clone(), second.clone()],
        JobOptions {
            operation: Operation::PdfMerge,
            ..JobOptions::default()
        },
    );
    assert_eq!(merged.len(), 1);
    assert_pdf(&merged[0]);
    let split = fixture.run(
        merged,
        JobOptions {
            operation: Operation::PdfSplit,
            ..JobOptions::default()
        },
    );
    assert_eq!(split.len(), 2);
    for page in split {
        assert_pdf(&page);
    }
    for original in [&first, &second] {
        assert_eq!(fs::read(original).unwrap(), bytes);
    }
}

#[test]
#[ignore = "requires ImageMagick 7"]
fn imagemagick_resizes_a_bitmap_and_writes_png() {
    let mut bmp = [0_u8; 58];
    bmp[..2].copy_from_slice(b"BM");
    bmp[2] = 58; // File length.
    bmp[10] = 54; // Pixel data offset.
    bmp[14] = 40; // DIB header length.
    bmp[18] = 1; // Width.
    bmp[22] = 1; // Height.
    bmp[26] = 1; // One color plane.
    bmp[28] = 24; // Bits per pixel.
    bmp[34] = 4; // One padded scan line.
    bmp[56] = 255; // Red channel.

    let fixture = Fixture::new();
    let path = fixture.input("image sample.bmp", &bmp);
    let outputs = fixture.run(
        vec![path],
        JobOptions {
            operation: Operation::Resize,
            format: Some("png".into()),
            width: Some(3),
            height: Some(3),
            ..JobOptions::default()
        },
    );
    assert_eq!(outputs.len(), 1);
    assert_eq!(outputs[0].extension(), Some(OsStr::new("png")));
    let png = fs::read(&outputs[0]).unwrap();
    assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
    assert_eq!(&png[12..16], b"IHDR");
    assert_eq!(&png[16..20], &3_u32.to_be_bytes());
    assert_eq!(&png[20..24], &3_u32.to_be_bytes());
}

#[test]
#[ignore = "requires 7-Zip"]
fn seven_zip_repacks_zip_with_nested_file_contents_intact() {
    let zip_path = "nested/note.txt";
    let content = b"OmniConvert archive test\n";
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    zip.start_file(zip_path, SimpleFileOptions::default())
        .unwrap();
    zip.write_all(content).unwrap();
    let bytes = zip.finish().unwrap().into_inner();

    let fixture = Fixture::new();
    let archive = fixture.input("archive sample.zip", &bytes);
    let outputs = fixture.run(
        vec![archive],
        JobOptions {
            operation: Operation::Convert,
            format: Some("7z".into()),
            ..JobOptions::default()
        },
    );
    assert_eq!(outputs.len(), 1);
    assert_eq!(outputs[0].extension(), Some(OsStr::new("7z")));
    let binary = dependencies::resolve("7zip", fixture.queue.managed()).unwrap();
    let output = Command::new(binary)
        .args(["e", "-so", "--"])
        .arg(&outputs[0])
        .arg(zip_path)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(output.stdout, content);
}

#[test]
#[ignore = "requires LibreOffice"]
fn libreoffice_converts_text_and_spreadsheet_files_locally() {
    let fixture = Fixture::new();
    let document = fixture.input(
        "document sample.rtf",
        br"{\rtf1\ansi OmniConvert local document.}",
    );
    let pdf = fixture.run(
        vec![document],
        JobOptions {
            format: Some("pdf".into()),
            ..JobOptions::default()
        },
    );
    assert_eq!(pdf.len(), 1);
    assert_pdf(&pdf[0]);

    let source = fixture.input("sheet sample.csv", b"Name,Value\nLocal,42\nLiteral,=2+2\n");
    let workbook = fixture.run(
        vec![source],
        JobOptions {
            format: Some("xlsx".into()),
            ..JobOptions::default()
        },
    );
    assert_eq!(workbook.len(), 1);
    let export = fixture.run(
        workbook,
        JobOptions {
            format: Some("csv".into()),
            ..JobOptions::default()
        },
    );
    let csv = fs::read_to_string(&export[0]).unwrap();
    assert!(csv.contains("Local,42"));
    assert!(csv.contains("=2+2"));
}

#[test]
#[ignore = "requires Calibre"]
fn calibre_converts_detected_epub_and_preserves_chapter_text() {
    let fixture = Fixture::new();
    let mut epub = ZipWriter::new(Cursor::new(Vec::new()));
    let entries = [
        ("mimetype", "application/epub+zip"),
        (
            "META-INF/container.xml",
            r#"<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#,
        ),
        (
            "content.opf",
            r#"<?xml version="1.0"?><package version="2.0" unique-identifier="bookid" xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>OmniConvert QA</dc:title><dc:language>en</dc:language><dc:identifier id="bookid">urn:omniconvert:test</dc:identifier></metadata><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>"#,
        ),
        (
            "chapter.xhtml",
            r#"<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>OmniConvert QA</title></head><body><p>Local ebook verification text.</p></body></html>"#,
        ),
    ];
    for (name, content) in entries {
        epub.start_file(
            name,
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored),
        )
        .unwrap();
        epub.write_all(content.as_bytes()).unwrap();
    }
    let source = fixture.input("renamed ebook.data", &epub.finish().unwrap().into_inner());
    let mobi = fixture.run(
        vec![source],
        JobOptions {
            format: Some("mobi".into()),
            ..JobOptions::default()
        },
    );
    assert_eq!(&fs::read(&mobi[0]).unwrap()[60..68], b"BOOKMOBI");

    let exported_text = fixture.run(
        mobi,
        JobOptions {
            format: Some("txt".into()),
            ..JobOptions::default()
        },
    );
    assert!(fs::read_to_string(&exported_text[0])
        .unwrap()
        .contains("Local ebook verification text."));
}

#[test]
#[ignore = "requires FFmpeg and FFprobe"]
fn ffmpeg_video_codecs_and_hardware_fallback() {
    use omniconvert::engine::Hardware;
    use omniconvert::media::MediaOptions;

    let fixture = Fixture::new();
    let ffmpeg = dependencies::resolve("ffmpeg", fixture.queue.managed()).unwrap();
    let ffprobe = dependencies::resolve("ffprobe", fixture.queue.managed()).unwrap();
    let source = fixture.dir.path().join("video.mkv");
    let generated = Command::new(ffmpeg)
        .args([
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=64x48:rate=10",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=1000:sample_rate=48000",
            "-t",
            "0.6",
            "-c:v",
            "mpeg4",
            "-c:a",
            "pcm_s16le",
        ])
        .arg(&source)
        .output()
        .unwrap();
    assert!(generated.status.success(), "{:?}", generated.stderr);
    let verify = |file: &Path, expected: &str| {
        let result = Command::new(&ffprobe)
            .args([
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=codec_name",
                "-of",
                "default=nw=1:nk=1",
            ])
            .arg(file)
            .output()
            .unwrap();
        assert!(result.status.success(), "{:?}", result.stderr);
        let stdout = String::from_utf8_lossy(&result.stdout);
        let mut codecs = stdout.lines().filter(|line| !line.is_empty()).peekable();
        assert!(
            codecs.peek().is_some() && codecs.all(|codec| codec == expected),
            "Expected {expected}, received {stdout}"
        );
    };
    for (format, codec, expected) in [
        ("mp4", "h264", "h264"),
        ("mp4", "hevc", "hevc"),
        ("webm", "av1", "av1"),
        ("webm", "vp9", "vp9"),
        ("mov", "prores", "prores"),
        ("avi", "mpeg4", "mpeg4"),
        ("wmv", "wmv2", "wmv2"),
        ("flv", "flv", "flv1"),
        ("mpeg", "mpeg2", "mpeg2video"),
        ("ts", "h264", "h264"),
        ("m2ts", "h264", "h264"),
        ("3gp", "mpeg4", "mpeg4"),
        ("ogv", "theora", "theora"),
        ("gif", "gif", "gif"),
        ("apng", "apng", "apng"),
        ("png", "png", "png"),
    ] {
        let media = MediaOptions {
            codec: Some(codec.into()),
            fps: Some(25),
            ..MediaOptions::default()
        };
        let paths = fixture.run(
            vec![source.clone()],
            JobOptions {
                format: Some(format.into()),
                media: Some(media),
                ..JobOptions::default()
            },
        );
        verify(&paths[0], expected);
        println!("VERIFIED video {format}/{codec}");
    }

    let encoded = fixture.run(
        vec![source.clone()],
        JobOptions {
            format: Some("mp4".into()),
            width: Some(40),
            height: Some(32),
            media: Some(MediaOptions {
                bitrate: Some(220),
                two_pass: true,
                start: Some(0.1),
                duration: Some(0.4),
                crop: Some([0, 0, 48, 32]),
                rotate: Some(90),
                normalize: true,
                ..MediaOptions::default()
            }),
            ..JobOptions::default()
        },
    );
    verify(&encoded[0], "h264");
    for hardware in [Hardware::Nvenc, Hardware::Qsv, Hardware::Amf] {
        let paths = fixture.run(
            vec![source.clone()],
            JobOptions {
                format: Some("mp4".into()),
                hardware,
                ..JobOptions::default()
            },
        );
        verify(&paths[0], "h264");
        let job = fixture
            .queue
            .jobs()
            .into_iter()
            .find(|job| job.outputs == paths)
            .unwrap();
        if job.warning.is_some() {
            let _ = writeln!(
                std::io::stderr().lock(),
                "SKIPPED hardware {hardware:?}: software fallback verified"
            );
        } else {
            println!("VERIFIED hardware {hardware:?}");
        }
    }
}

#[test]
#[ignore = "requires FFmpeg and FFprobe"]
fn ffmpeg_converts_subtitles_and_watches_for_new_audio() {
    use omniconvert::queue::WatchRule;
    let fixture = Fixture::new();
    let srt = fixture.input(
        "captions.srt",
        b"1\n00:00:00,000 --> 00:00:00,500\nOmniConvert caption\n",
    );
    let outputs = fixture.run(
        vec![srt],
        JobOptions {
            format: Some("vtt".into()),
            ..JobOptions::default()
        },
    );
    let caption = fs::read_to_string(&outputs[0]).unwrap();
    assert!(caption.starts_with("WEBVTT") && caption.contains("OmniConvert caption"));
    let watched = fixture.dir.path().join("watched");
    fs::create_dir(&watched).unwrap();
    fs::write(watched.join("existing.wav"), pcm_wave()).unwrap();
    fixture
        .queue
        .save_watch(Some(WatchRule {
            folder: watched.clone(),
            output: fixture.dir.path().join("watch-output"),
            format: "flac".into(),
        }))
        .unwrap();
    thread::sleep(Duration::from_millis(800));
    fs::write(watched.join("arrived.wav"), pcm_wave()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    let job = loop {
        let jobs = fixture.queue.jobs();
        assert!(!jobs.iter().any(|job| job.label == "existing.wav"));
        if let Some(job) = jobs.into_iter().find(|job| job.label == "arrived.wav") {
            break job;
        }
        assert!(Instant::now() < deadline, "watch conversion was not queued");
        thread::sleep(Duration::from_millis(40));
    };
    let job = wait_for_job(&fixture.queue, &job.id);
    assert_eq!(job.status, Status::Completed, "{:?}", job.error);
    assert!(fs::read(&job.outputs[0]).unwrap().starts_with(b"fLaC"));
}

#[test]
#[ignore = "requires QPDF"]
fn qpdf_surfaces_recovery_warnings() {
    let fixture = Fixture::new();
    let mut bytes = one_page_pdf();
    let start = bytes
        .windows(10)
        .position(|part| part == b"startxref\n")
        .unwrap()
        + 10;
    bytes[start] = b'0';
    let input = fixture.input("damaged.pdf", &bytes);
    let outputs = fixture.run(vec![input], JobOptions::default());
    assert_pdf(&outputs[0]);
    let job = fixture
        .queue
        .jobs()
        .into_iter()
        .find(|job| job.outputs == outputs)
        .unwrap();
    assert!(job
        .warning
        .is_some_and(|warning| warning.contains("WARNING")));
}

#[test]
#[ignore = "requires FFmpeg and FFprobe"]
fn ffmpeg_failed_batch_cleans_staging_and_retries_under_the_same_id() {
    let fixture = Fixture::new();
    let first = fixture.input("first.wav", &pcm_wave());
    let mut damaged = pcm_wave();
    damaged.truncate(12);
    let second = fixture.input("second.wav", &damaged);
    let output = fixture.queue.settings().output_dir;
    let job = fixture
        .queue
        .enqueue(JobRequest {
            inputs: vec![first, second.clone()],
            options: JobOptions {
                format: Some("flac".into()),
                ..JobOptions::default()
            },
            output_dir: None,
        })
        .unwrap();
    let failed = wait_for_job(&fixture.queue, &job.id);
    assert_eq!(failed.status, Status::Failed);
    assert!(failed.error.unwrap().contains("ffmpeg exited"));
    assert!(failed.outputs.is_empty());
    assert_eq!(fs::read_dir(&output).unwrap().count(), 0);

    fs::write(second, pcm_wave()).unwrap();
    assert_eq!(fixture.queue.retry(&job.id).unwrap().id, job.id);
    let completed = wait_for_job(&fixture.queue, &job.id);
    assert_eq!(completed.status, Status::Completed, "{:?}", completed.error);
    assert_eq!(completed.outputs.len(), 2);
    assert_eq!(fs::read_dir(output).unwrap().count(), 2);
}

#[test]
#[ignore = "requires FFmpeg and FFprobe"]
fn ffmpeg_deduplicates_recent_completions_until_run_again() {
    let fixture = Fixture::new();
    let input = fixture.input("same.wav", &pcm_wave());
    let request = JobRequest {
        inputs: vec![input],
        options: JobOptions {
            format: Some("flac".into()),
            ..JobOptions::default()
        },
        output_dir: None,
    };
    let first = fixture.queue.enqueue(request.clone()).unwrap();
    let completed = wait_for_job(&fixture.queue, &first.id);
    assert_eq!(completed.status, Status::Completed, "{:?}", completed.error);
    let saved = fs::read(&completed.outputs[0]).unwrap();

    let duplicate = fixture.queue.enqueue(request).unwrap();
    assert_eq!(duplicate.id, first.id);
    assert_eq!(duplicate.outputs, completed.outputs);
    assert_eq!(
        fs::read_dir(fixture.queue.settings().output_dir)
            .unwrap()
            .count(),
        1
    );

    let repeated = fixture.queue.repeat(&first.id).unwrap();
    assert_ne!(repeated.id, first.id);
    let repeated = wait_for_job(&fixture.queue, &repeated.id);
    assert_eq!(repeated.status, Status::Completed, "{:?}", repeated.error);
    assert_ne!(repeated.outputs, completed.outputs);
    assert_eq!(fs::read(&completed.outputs[0]).unwrap(), saved);
    assert_eq!(
        fs::read_dir(fixture.queue.settings().output_dir)
            .unwrap()
            .count(),
        2
    );
}
