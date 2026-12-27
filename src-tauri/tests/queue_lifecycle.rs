use omniconvert::engine::{JobOptions, Operation};
use omniconvert::queue::{inspect_files, JobRequest, Queue, Settings, Status};
use std::fs;
use std::thread;
use std::time::{Duration, Instant};

#[test]
fn persists_terminal_jobs_and_settings_and_retries_a_failed_request() {
    let temp = tempfile::tempdir().unwrap();
    let data = temp.path().join("data");
    let output = temp.path().join("output");
    let source = temp.path().join("notes.txt");
    fs::write(&source, "sample input").unwrap();

    let queue = Queue::start(data.clone(), output.clone()).unwrap();
    assert!(Queue::start(data.clone(), output.clone()).is_err());
    queue
        .save_settings(Settings {
            output_dir: output.clone(),
            theme: "light".into(),
        })
        .unwrap();
    let first = queue
        .enqueue(JobRequest {
            inputs: vec![source.clone()],
            options: JobOptions {
                operation: Operation::Convert,
                format: Some("mp3".into()),
                ..JobOptions::default()
            },
            output_dir: None,
        })
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        let job = queue
            .jobs()
            .into_iter()
            .find(|job| job.id == first.id)
            .unwrap();
        if job.status == Status::Failed {
            assert!(job.error.unwrap().contains("cannot produce mp3"));
            break;
        }
        assert!(Instant::now() < deadline);
        thread::sleep(Duration::from_millis(15));
    }
    queue.shutdown();
    drop(queue);

    let reopened = Queue::start(data, output.clone()).unwrap();
    assert_eq!(reopened.settings().theme, "light");
    assert_eq!(reopened.jobs()[0].id, first.id);
    assert_eq!(reopened.jobs()[0].status, Status::Failed);
    assert_eq!(reopened.retry(&first.id).unwrap().id, first.id);
    reopened.shutdown();
    reopened.clear_history().unwrap();
    assert!(reopened.jobs().is_empty());
    assert_eq!(fs::read_to_string(source).unwrap(), "sample input");
    assert_eq!(fs::read_dir(output).unwrap().count(), 0);
}

#[test]
fn inspection_recognizes_content_and_allows_regular_unknowns_for_archiving() {
    let temp = tempfile::tempdir().unwrap();
    let pdf = temp.path().join("document.bin");
    let unknown = temp.path().join("project.xyz");
    fs::write(&pdf, b"%PDF-1.4\n").unwrap();
    fs::write(&unknown, b"untagged data").unwrap();
    assert_eq!(inspect_files(vec![pdf], false).unwrap()[0].format, "pdf");
    assert!(inspect_files(vec![unknown.clone()], false).is_err());
    assert!(inspect_files(vec![unknown], true).unwrap()[0]
        .outputs
        .is_empty());
    assert!(inspect_files(vec![temp.path().to_path_buf()], true).is_err());
}

#[test]
fn identical_submissions_share_an_active_job() {
    let temp = tempfile::tempdir().unwrap();
    let input = temp.path().join("sample.txt");
    fs::write(&input, "sample input").unwrap();
    let queue = Queue::start(temp.path().join("data"), temp.path().join("output")).unwrap();
    let request = JobRequest {
        inputs: vec![input],
        options: JobOptions {
            format: Some("docx".into()),
            ..JobOptions::default()
        },
        output_dir: None,
    };
    let (first, second) = thread::scope(|scope| {
        let a = scope.spawn(|| queue.enqueue(request.clone()).unwrap());
        let b = queue.enqueue(request.clone()).unwrap();
        (a.join().unwrap(), b)
    });
    queue.shutdown();
    assert_eq!(first.id, second.id);
}

#[test]
fn preserves_corrupt_state_and_starts_empty() {
    let root = tempfile::tempdir().unwrap();
    let data = root.path().join("data");
    fs::create_dir_all(&data).unwrap();
    fs::write(data.join("state.json"), b"{broken file").unwrap();
    let queue = Queue::start(data.clone(), root.path().join("output")).unwrap();
    queue.shutdown();
    assert!(queue.jobs().is_empty());
    let backup = fs::read_dir(data)
        .unwrap()
        .map(Result::unwrap)
        .find(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with("state.json.corrupt-")
        })
        .unwrap();
    assert_eq!(fs::read(backup.path()).unwrap(), b"{broken file");
}

#[test]
fn missing_output_folder_requires_a_choice() {
    let root = tempfile::tempdir().unwrap();
    let input = root.path().join("notes.txt");
    fs::write(&input, b"sample").unwrap();
    let queue = Queue::start(root.path().join("data"), std::path::PathBuf::new()).unwrap();
    let request = JobRequest {
        inputs: vec![input],
        options: JobOptions::default(),
        output_dir: None,
    };
    let error = queue.enqueue(request).err().unwrap();
    queue.shutdown();
    assert_eq!(error, "Choose an output folder before starting a job.");
    assert!(queue.jobs().is_empty());
}

#[test]
fn restarts_a_job_that_was_still_queued() {
    let root = tempfile::tempdir().unwrap();
    let data = root.path().join("data");
    let output = root.path().join("output");
    fs::create_dir(&data).unwrap();
    let input = root.path().join("notes.txt");
    fs::write(&input, "sample text").unwrap();
    let state = serde_json::json!({
        "settings": {"outputDir": output, "theme": "system"}, "next_id": 2,
        "jobs": [{
            "request": {"inputs": [input], "options": {"format": "mp3"}, "outputDir": output},
            "view": {"id":"1", "label":"Notes", "operation":"convert", "status":"queued", "outputs":[], "createdAt":0}
        }]
    });
    fs::write(data.join("state.json"), state.to_string()).unwrap();

    let queue = Queue::start(data, output.clone()).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        let job = &queue.jobs()[0];
        assert_eq!(job.id, "1");
        if job.status == Status::Failed {
            assert!(job.error.as_deref().unwrap().contains("cannot produce mp3"));
            break;
        }
        assert!(Instant::now() < deadline);
        thread::sleep(Duration::from_millis(15));
    }
    queue.shutdown();
    assert_eq!(fs::read_dir(output).unwrap().count(), 0);
}
