use serde::Deserialize;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{Manager, RunEvent, Url};

#[derive(Debug, Deserialize)]
struct BridgeReadyInfo {
    url: String,
    #[allow(dead_code)]
    port: u16,
}

struct BridgePaths {
    server_script: PathBuf,
    project_root: PathBuf,
    editor_dist: Option<PathBuf>,
}

struct BridgeState {
    child: Mutex<Option<Child>>,
    ready_file: Mutex<Option<PathBuf>>,
}

fn log_line(msg: &str) {
    eprintln!("[Tauri] {msg}");
    if let Ok(mut f) = OpenOptions::new()
        .create(true)
        .append(true)
        .open(std::env::temp_dir().join("b50-studio-desktop.log"))
    {
        let _ = writeln!(f, "[pid={}] {msg}", std::process::id());
    }
}

fn is_project_root(dir: &Path) -> bool {
    dir.join("package.json").is_file()
        && dir.join("src").join("render-clip-cli.ts").is_file()
        && dir.join("desktop").join("server.mjs").is_file()
}

fn build_paths_from_root(root: PathBuf) -> BridgePaths {
    let server_script = root.join("desktop").join("server.mjs");
    let dist = root.join("editor").join("dist");
    let editor_dist = if dist.join("index.html").is_file() {
        Some(dist)
    } else {
        None
    };
    BridgePaths {
        server_script,
        project_root: root,
        editor_dist,
    }
}

fn search_ancestors_for_root(start: &Path, max_depth: usize) -> Option<PathBuf> {
    let mut cur = Some(start);
    for _ in 0..=max_depth {
        let dir = cur?;
        if is_project_root(dir) {
            return Some(dir.to_path_buf());
        }
        cur = dir.parent();
    }
    None
}

fn locate_bridge_paths(app: &tauri::App) -> BridgePaths {
    // 1. Explicit user/env override (B50_STUDIO_ROOT)
    if let Ok(env_root) = std::env::var("B50_STUDIO_ROOT") {
        let p = PathBuf::from(env_root);
        if is_project_root(&p) {
            return build_paths_from_root(p);
        }
    }

    // 2. Walk up from the running executable (handles target/release/ and portable folders)
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            if let Some(root) = search_ancestors_for_root(exe_dir, 6) {
                return build_paths_from_root(root);
            }
        }
    }

    // 3. Walk up from current working directory
    if let Ok(cwd) = std::env::current_dir() {
        if let Some(root) = search_ancestors_for_root(&cwd, 6) {
            return build_paths_from_root(root);
        }
    }

    // 4. Compile-time repository root fallback (allows copying standalone .exe to a trial folder on this machine)
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(repo_root) = manifest_dir.parent().and_then(|p| p.parent()) {
        if is_project_root(repo_root) {
            return build_paths_from_root(repo_root.to_path_buf());
        }
    }

    // 5. Bundled resource fallback (installed app with bundled server.mjs)
    if let Ok(resource_dir) = app.path().resource_dir() {
        for candidate in [
            resource_dir.join("server.mjs"),
            resource_dir.join("_up_").join("server.mjs"),
        ] {
            if candidate.is_file() {
                let project_root = candidate
                    .parent()
                    .and_then(|p| p.parent())
                    .unwrap_or(&resource_dir)
                    .to_path_buf();
                return BridgePaths {
                    server_script: candidate,
                    project_root,
                    editor_dist: None,
                };
            }
        }
    }

    // Last resort
    let fallback_root = manifest_dir
        .parent()
        .and_then(|p| p.parent())
        .unwrap_or(&manifest_dir)
        .to_path_buf();
    build_paths_from_root(fallback_root)
}

fn terminate_child(child: &mut Child) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let _ = Command::new("taskkill")
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn start_local_bridge(paths: &BridgePaths) -> Result<(Child, BridgeReadyInfo, PathBuf), String> {
    let ready_file = std::env::temp_dir().join(format!(
        "b50-studio-ready-{}.json",
        std::process::id()
    ));
    let _ = fs::remove_file(&ready_file);

    log_line(&format!(
        "Starting local bridge: script={} cwd={}",
        paths.server_script.display(),
        paths.project_root.display()
    ));

    let mut cmd = Command::new("node");
    cmd.arg(&paths.server_script)
        .arg("--port")
        .arg("0")
        .arg("--ready-file")
        .arg(&ready_file)
        .current_dir(&paths.project_root)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    if let Some(ref dist_dir) = paths.editor_dist {
        cmd.arg("--editor-dist").arg(dist_dir);
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn local Node bridge (`node`): {e}"))?;

    let deadline = Instant::now() + Duration::from_secs(20);
    while Instant::now() < deadline {
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!(
                "Local Node bridge exited early with status: {status}"
            ));
        }
        if let Ok(raw) = fs::read_to_string(&ready_file) {
            if let Ok(info) = serde_json::from_str::<BridgeReadyInfo>(&raw) {
                if !info.url.is_empty() {
                    log_line(&format!("Local bridge ready at {}", info.url));
                    return Ok((child, info, ready_file));
                }
            }
        }
        thread::sleep(Duration::from_millis(100));
    }

    terminate_child(&mut child);
    Err("Timed out waiting for local desktop bridge server".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let bridge_state = BridgeState {
        child: Mutex::new(None),
        ready_file: Mutex::new(None),
    };

    let app = tauri::Builder::default()
        .manage(bridge_state)
        .setup(|app| {
            let paths = locate_bridge_paths(app);
            match start_local_bridge(&paths) {
                Ok((child, info, ready_file)) => {
                    let state = app.state::<BridgeState>();
                    if let Ok(mut guard) = state.child.lock() {
                        *guard = Some(child);
                    }
                    if let Ok(mut guard) = state.ready_file.lock() {
                        *guard = Some(ready_file);
                    }
                    if let Some(window) = app.get_webview_window("main") {
                        if let Ok(parsed_url) = Url::parse(&info.url) {
                            let _ = window.navigate(parsed_url);
                        }
                    }
                }
                Err(err) => {
                    log_line(&format!("Failed to start local desktop bridge: {err}"));
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building maimai B50 Video Studio Desktop");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<BridgeState>();
            if let Ok(mut guard) = state.child.lock() {
                if let Some(mut child) = guard.take() {
                    log_line(&format!("Stopping local bridge (pid={})", child.id()));
                    terminate_child(&mut child);
                }
            }
            if let Ok(mut guard) = state.ready_file.lock() {
                if let Some(path) = guard.take() {
                    let _ = fs::remove_file(path);
                }
            };
        }
    });
}
