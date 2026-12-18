//! 新しいウィンドウを開くコマンド.

use std::sync::atomic::{AtomicU32, Ordering};

use tauri::{AppHandle, Runtime, State, WebviewWindowBuilder};

/// 最初のウィンドウの名前 (`tauri.conf.json` の設定のとおり).
pub const MAIN_LABEL: &str = "main";

/// 新しいウィンドウに付ける名前の番号を数える. 最初のウィンドウを 1 番として, 2 番から振る.
///
/// 名前は `w2`, `w3`, ... になる (権限の `capabilities/default.json` が, この名前に当たる).
pub struct WindowCounter(AtomicU32);

impl Default for WindowCounter {
    fn default() -> Self {
        Self(AtomicU32::new(2))
    }
}

impl WindowCounter {
    /// 次のウィンドウの名前を返して, 番号を 1 つ進める.
    ///
    /// # Returns
    ///
    /// `w` に番号を付けた名前 (`w2`, `w3`, ...).
    pub fn next_label(&self) -> String {
        format!("w{}", self.0.fetch_add(1, Ordering::Relaxed))
    }
}

/// 新しいウィンドウを開きます. 大きさなどは, 最初のウィンドウと同じ設定 (`tauri.conf.json`) です.
///
/// ウィンドウの作成は, 同期のコマンドの中では行えない (Windows で止まることがある) ので, 非同期にしています.
///
/// # Arguments
///
/// * `app` - アプリケーションのハンドル.
/// * `counter` - ウィンドウの名前の番号.
///
/// # Returns
///
/// 成功した場合は [`Ok`]. 設定が無いか, 作成に失敗した場合は, 理由の文字列.
// ウィンドウの作成は Tauri のランタイムが要るので, cargo test では検証できない.
#[cfg(not(tarpaulin_include))]
#[tauri::command]
#[specta::specta]
pub async fn new_window<R: Runtime>(
    app: AppHandle<R>,
    counter: State<'_, WindowCounter>,
) -> Result<(), String> {
    let mut config = app
        .config()
        .app
        .windows
        .first()
        .cloned()
        .ok_or_else(|| "no window config".to_string())?;
    config.label = counter.next_label();
    log::info!("Opening a new window: label={}", config.label);
    WebviewWindowBuilder::from_config(&app, &config)
        .and_then(WebviewWindowBuilder::build)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
#[path = "../../tests/unit/commands/test_window.rs"]
mod tests;
