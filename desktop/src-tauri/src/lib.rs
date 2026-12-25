use serde::Deserialize;
use std::fs;
use std::path::PathBuf;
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

struct BridgeState {
    child: Mutex<Option<Child>>,
    ready_file: Mutex<Option<PathBuf>>,
}

fn locate_server_script(app: &tauri::App) -> PathBuf {
    if let Ok(resource_dir) = app.path().resource_dir() {
        let bundled = resource_dir.join("server.mjs");
        if bundled.exists() {
            return bundled;
        }
    }
    // Development fallback: desktop/src-tauri -> desktop/server.mjs
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest_dir.join("..").join("server.mjs")
}

fn start_local_bridge(server_script: &PathBuf) -> Result<(Child, BridgeReadyInfo, PathBuf), String> {
    let ready_file = std::env::temp_dir().join(format!(
        "b50-studio-ready-{}.json",
        std::process::id()
    ));
    let _ = fs::remove_file(&ready_file);

    let mut cmd = Command::new("node");
    cmd.arg(server_script)
        .arg("--port")
        .arg("0")
        .arg("--ready-file")
        .arg(&ready_file)
        .stdin(Stdio::null())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit());

    if let Some(desktop_dir) = server_script.parent() {
        if let Some(project_root) = desktop_dir.parent() {
            cmd.current_dir(project_root);
        }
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
            return Err(format!("Local Node bridge exited early with status: {status}"));
        }
        if let Ok(raw) = fs::read_to_string(&ready_file) {
            if let Ok(info) = serde_json::from_str::<BridgeReadyInfo>(&raw) {
                if !info.url.is_empty() {
                    return Ok((child, info, ready_file));
                }
            }
        }
        thread::sleep(Duration::from_millis(120));
    }

    let _ = child.kill();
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
            let server_script = locate_server_script(app);
            match start_local_bridge(&server_script) {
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
                    eprintln!("[Tauri] Failed to start local desktop bridge: {err}");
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
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
            if let Ok(mut guard) = state.ready_file.lock() {
                if let Some(path) = guard.take() {
                    let _ = fs::remove_file(path);
                }
            }
        }
    });
}
