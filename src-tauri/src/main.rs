// Desktop shell. It only opens a window and loads the built web bundle, so the
// game code stays the same as the browser build.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("imperium failed to start");
}
