// The Desk desktop app: a native window around the same React bundle the web
// build serves (bun run build:desktop -> dist-desktop/). All app logic stays in
// TypeScript; Rust commands get added here when a feature needs the OS.
//
// Files: the dialog plugin shows the system Open and Save dialogs, the fs
// plugin reads and writes the files the user picks (see
// packages/platform/desktopFiles.ts and capabilities/default.json).
//
// Updates: the http plugin lets the app read https://desk.nexys.io/health.json
// (the release the site runs, written by ci.yml) without CORS. When that
// release is newer, packages/platform/desktopUpdate.ts offers the download.
mod connect;

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{Emitter, Manager};

/// The files Desk was asked to open: the ones it was started with, such as a
/// spreadsheet double-clicked in the file manager ("Open with Desk"), and the
/// ones double-clicked while it was already running. The shell takes them
/// with `take_launch_files`, at start and each time it hears OPEN_FILES_EVENT.
struct LaunchFiles(Mutex<Vec<String>>);

/// Tells the shell there are files waiting in LaunchFiles.
const OPEN_FILES_EVENT: &str = "desk://open-files";

#[tauri::command]
fn take_launch_files(state: tauri::State<LaunchFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

/// The files among a command line's arguments, as absolute paths. Flags are
/// for the runtime; file:// URLs come from some file managers.
fn files_in_args<I: IntoIterator<Item = OsString>>(args: I, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .map(PathBuf::from)
        .filter(|p| !p.to_string_lossy().starts_with('-'))
        .map(|p| match p.to_str().and_then(file_url_path) {
            Some(path) => path,
            None => p,
        })
        .map(|p| if p.is_absolute() { p } else { cwd.join(p) })
        .filter(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

/// "/home/ann/My Budget.xlsx" for "file:///home/ann/My%20Budget.xlsx".
fn file_url_path(s: &str) -> Option<PathBuf> {
    let rest = s.strip_prefix("file://")?;
    // file://localhost/… and file:///…
    let rest = rest.strip_prefix("localhost").unwrap_or(rest);
    Some(PathBuf::from(percent_decode(rest)))
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = &bytes[i + 1..i + 3];
            if hex.iter().all(u8::is_ascii_hexdigit) {
                let b = u8::from_str_radix(std::str::from_utf8(hex).unwrap(), 16).unwrap();
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Queue files for the shell, tell it, and bring the window forward.
fn open_files(app: &tauri::AppHandle, files: Vec<String>) {
    if files.is_empty() {
        return;
    }
    app.state::<LaunchFiles>().0.lock().unwrap().extend(files);
    let _ = app.emit(OPEN_FILES_EVENT, ());
    if let Some(window) = app.webview_windows().values().next() {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let cwd = std::env::current_dir().unwrap_or_default();
    let started_with = files_in_args(std::env::args_os().skip(1), &cwd);
    tauri::Builder::default()
        // First, so a second Desk hands its files to this one and quits
        // before setting anything else up
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let files = files_in_args(
                args.into_iter().skip(1).map(OsString::from),
                Path::new(&cwd),
            );
            if files.is_empty() {
                // Desk started again from the menu: show the window there is
                if let Some(window) = app.webview_windows().values().next() {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            } else {
                open_files(app, files);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .manage(LaunchFiles(Mutex::new(started_with)))
        .manage(connect::ConnectAnswer::default())
        .invoke_handler(tauri::generate_handler![
            take_launch_files,
            connect::connect_listen,
            connect::connect_answer,
            connect::open_in_browser
        ])
        .build(tauri::generate_context!())
        .expect("error while building the Desk desktop app")
        .run(|_app, _event| {
            // macOS hands files over as an event, not on the command line:
            // at start and while running alike
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = _event {
                let files = urls
                    .into_iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .filter(|p| p.is_file())
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                open_files(_app, files);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_file_urls() {
        assert_eq!(
            file_url_path("file:///home/ann/My%20Budget.xlsx"),
            Some(PathBuf::from("/home/ann/My Budget.xlsx"))
        );
        assert_eq!(
            file_url_path("file://localhost/tmp/a.md"),
            Some(PathBuf::from("/tmp/a.md"))
        );
        assert_eq!(file_url_path("/tmp/a.md"), None);
        assert_eq!(percent_decode("%C3%A9t%C3%A9.docx"), "été.docx");
        assert_eq!(percent_decode("100%"), "100%");
    }

    #[test]
    fn finds_files_among_arguments() {
        let dir = std::env::temp_dir().join(format!("desk-args-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a b.csv"), "x").unwrap();
        let args = ["--flag", "a b.csv", "missing.xlsx", "file:///nowhere/x.docx"]
            .map(OsString::from);
        assert_eq!(
            files_in_args(args, &dir),
            vec![dir.join("a b.csv").to_string_lossy().into_owned()]
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
