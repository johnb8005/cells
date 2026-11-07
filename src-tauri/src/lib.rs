// The Desk desktop app: a native window around the same React bundle the web
// build serves (bun run build:desktop -> dist-desktop/). All app logic stays in
// TypeScript; Rust commands get added here when a feature needs the OS.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running the Desk desktop app");
}
