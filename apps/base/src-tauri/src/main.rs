// リリース版ではコンソール窓を出さない
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// スタート画面のボタンの開き先（exe と同じ場所の launcher.json）。
/// USB のドライブ文字が変わっても動くよう、exe の場所からの相対パスで書く。
#[derive(Serialize, Deserialize)]
struct LauncherConfig {
    /// ブリーフィング（既定のブラウザで開く）
    briefing: String,
    /// 航空気象情報（.bat は黒い画面を出さずに実行する）
    weather: String,
}

impl Default for LauncherConfig {
    fn default() -> Self {
        Self {
            briefing: "HeliBriefing\\index.html".into(),
            weather: "METAR\\METAR_TAF_起動.bat".into(),
        }
    }
}

/// exe のあるフォルダ（USB の一番上）
fn exe_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| PathBuf::from("."))
}

/// launcher.json を読む。無ければ既定の内容で作る
fn load_config(dir: &Path) -> Result<LauncherConfig, String> {
    let path = dir.join("launcher.json");
    if !path.exists() {
        let cfg = LauncherConfig::default();
        if let Ok(text) = serde_json::to_string_pretty(&cfg) {
            let _ = fs::write(&path, text);
        }
        return Ok(cfg);
    }
    let text = fs::read_to_string(&path).map_err(|e| format!("launcher.json を読めません（{e}）"))?;
    // メモ帳で保存したときに付く BOM を取り除く
    let text = text.trim_start_matches('\u{feff}');
    serde_json::from_str(text).map_err(|e| format!("launcher.json の書き方に誤りがあります（{e}）"))
}

/// スタート画面のボタンから呼ばれる。target は "briefing" か "weather"
#[tauri::command]
fn launch(target: String) -> Result<(), String> {
    let dir = exe_dir();
    let cfg = load_config(&dir)?;
    let rel = match target.as_str() {
        "briefing" => cfg.briefing,
        "weather" => cfg.weather,
        _ => return Err("不明なボタンです".into()),
    };
    let path = dir.join(&rel);
    if !path.exists() {
        return Err(format!(
            "{rel} が見つかりません。USB の一番上にある launcher.json の開き先を確認してください。"
        ));
    }
    open_path(&path)
}

#[cfg(windows)]
fn open_path(path: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let result = if ext == "bat" || ext == "cmd" {
        // バッチファイルは、そのフォルダで黒い画面を出さずに実行する
        Command::new("cmd")
            .arg("/C")
            .arg(path)
            .current_dir(path.parent().unwrap_or(Path::new(".")))
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
    } else {
        // それ以外（index.html など）は、Windows の既定のアプリで開く
        Command::new("explorer").arg(path).spawn()
    };
    result.map(|_| ()).map_err(|e| format!("開けませんでした（{e}）"))
}

#[cfg(not(windows))]
fn open_path(path: &Path) -> Result<(), String> {
    Command::new("xdg-open")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("開けませんでした（{e}）"))
}

/// スタート画面の「アプリを閉じる」から呼ばれる
#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

/// WebView2 の起動設定（全ウインドウで同じにする必要がある）。
/// 1つ目は Tauri の標準設定。2つ目は、画面を一度もクリックしていなくても
/// 散水ログ到着の警告音を鳴らせるようにする設定（空中消火のウインドウは自動で開くため）。
const BROWSER_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";

/// WebView2 のデータ（ログイン状態など）の保存先。全ウインドウで同じ場所を使う
fn data_dir() -> PathBuf {
    exe_dir().join("data")
}

/// スタート画面の「空中消火」から呼ばれる。空中消火を別のウインドウで開く
/// （すでに開いていれば、前面に出すだけ）。
/// Windows ではウインドウを作るコマンドは async にしないと固まることがある。
#[tauri::command]
async fn open_fire_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("fire") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "fire", WebviewUrl::App("index.html".into()))
        // 画面側で「空中消火のウインドウ」と分かるように目印を付ける
        .initialization_script("window.__FAL_WINDOW__ = 'fire';")
        .title("空中消火")
        .inner_size(1440.0, 900.0)
        .min_inner_size(1024.0, 700.0)
        .maximized(true)
        .data_directory(data_dir())
        .additional_browser_args(BROWSER_ARGS)
        .build()
        .map(|_| ())
        .map_err(|e| format!("空中消火の画面を開けませんでした（{e}）"))
}

/// 空中消火のウインドウの「メニューに戻る」から呼ばれる。メインメニューを前面に出す
#[tauri::command]
fn focus_main(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// メインメニューの × が最後に押された時刻（ミリ秒）
static LAST_MAIN_CLOSE: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![launch, quit_app, open_fire_window, focus_main])
        // メインメニューの × ：すぐには閉じず、画面に「アプリを閉じますか？」を出す。
        // （画面が反応しないときのため、5秒以内にもう一度 × を押したら閉じる）
        // 空中消火のウインドウの × は、そのウインドウだけを閉じる（メインメニューは残る）。
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    let now = now_ms();
                    let prev = LAST_MAIN_CLOSE.swap(now, Ordering::SeqCst);
                    if now.saturating_sub(prev) < 5000 {
                        window.app_handle().exit(0);
                        return;
                    }
                    api.prevent_close();
                    let _ = window.emit("main-close-requested", ());
                }
            }
        })
        .setup(|app| {
            let dir = exe_dir();
            // 初回起動時に launcher.json を用意しておく（中身はメモ帳で変更できる）
            let _ = load_config(&dir);

            // ログイン状態や端末内キャッシュ（WebView2 のデータ）を、
            // exe と同じ場所（USB メモリ内）の data フォルダに保存する
            let data_dir = data_dir();
            std::fs::create_dir_all(&data_dir)?;

            WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("運航支援システム")
                .inner_size(1440.0, 900.0)
                .min_inner_size(1024.0, 700.0)
                .maximized(true)
                .data_directory(data_dir)
                .additional_browser_args(BROWSER_ARGS)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("アプリを起動できませんでした");
}
