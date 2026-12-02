// The Desk desktop app: a native window around the same React bundle the web
// build serves (bun run build:desktop -> dist-desktop/). All app logic stays in
// TypeScript; Rust commands get added here when a feature needs the OS.
//
// Files: the dialog plugin shows the system Open and Save dialogs, the fs
// plugin reads and writes the files the user picks (see
// packages/platform/desktopFiles.ts and capabilities/default.json).
//
// Updates: on launch the app asks the updater plugin whether a newer signed
// build is published (the endpoint and public key are in tauri.conf.json, and
// ci.yml publishes latest.json with each release). The prompt and the relaunch
// after installing live in packages/platform/desktopUpdate.ts.
mod connect;

use std::path::PathBuf;
use std::sync::Mutex;

/// The files Desk was started with, such as a spreadsheet double-clicked in
/// the file manager ("Open with Desk"). The launcher takes them once.
struct LaunchFiles(Mutex<Vec<String>>);

#[tauri::command]
fn take_launch_files(state: tauri::State<LaunchFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

fn launch_files() -> Vec<String> {
    let cwd = std::env::current_dir().unwrap_or_default();
    std::env::args_os()
        .skip(1)
        .map(PathBuf::from)
        // Flags are for the runtime; file:// URLs come from some file managers
        .filter(|p| !p.to_string_lossy().starts_with('-'))
        .map(
            |p| match p.to_str().and_then(|s| s.strip_prefix("file://")) {
                Some(rest) => PathBuf::from(rest),
                None => p,
            },
        )
        .map(|p| if p.is_absolute() { p } else { cwd.join(p) })
        .filter(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(LaunchFiles(Mutex::new(launch_files())))
        .manage(connect::ConnectAnswer::default())
        .invoke_handler(tauri::generate_handler![
            take_launch_files,
            connect::connect_listen,
            connect::connect_answer,
            connect::open_in_browser
        ])
        .run(tauri::generate_context!())
        .expect("error while running the Desk desktop app");
}
