// リリース版ではコンソール窓を出さない
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use tauri::{WebviewUrl, WebviewWindowBuilder};

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            // ログイン状態や端末内キャッシュ（WebView2 のデータ）を、
            // exe と同じ場所（USB メモリ内）の data フォルダに保存する
            let data_dir: PathBuf = std::env::current_exe()?
                .parent()
                .map(|p| p.join("data"))
                .unwrap_or_else(|| PathBuf::from("data"));
            std::fs::create_dir_all(&data_dir)?;

            WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("空中消火 基地モニター")
                .inner_size(1440.0, 900.0)
                .min_inner_size(1024.0, 700.0)
                .maximized(true)
                .data_directory(data_dir)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("アプリを起動できませんでした");
}
