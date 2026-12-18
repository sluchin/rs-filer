//! ネイティブのメニューバーを作るモジュール (macOS のみ).
//!
//! 「〜について」を選ぶと, バックエンドが [`ABOUT_EVENT`] をフロントエンドへ送る.
//! 名前とバージョンなどは, フロントエンドのダイアログが出す.

/// 「〜について」のメニュー項目の ID.
pub const ABOUT_ID: &str = "about";

/// 「〜について」が選ばれたときに, フロントエンドへ送るイベントの名前.
pub const ABOUT_EVENT: &str = "menu-about";

/// 「〜について」の項目に付ける文字列.
///
/// # Arguments
///
/// * `name` - アプリの名前.
/// * `language` - 画面の言語 (`ja` なら日本語, それ以外は英語).
///
/// # Returns
///
/// 日本語なら「`<name>` について」, それ以外は "About `<name>`".
pub fn about_label(name: &str, language: &str) -> String {
    if language == "ja" {
        format!("{name} について")
    } else {
        format!("About {name}")
    }
}

/// メニューバーを作る (macOS のみ).
///
/// アプリのメニュー (「〜について」, 隠す, 終了) だけを作る. 編集のメニューは作らない (キー操作を横取りしないため).
/// macOS 以外の OS には, メニューバーを置かない. 画面の「≡」ボタンから開く.
///
/// # Arguments
///
/// * `app` - アプリのハンドル.
///
/// # Returns
///
/// 作ったメニュー.
// メニューは Tauri のランタイムが要り, macOS だけで使うので, cargo test では検証できない.
#[cfg(not(tarpaulin_include))]
#[cfg(target_os = "macos")]
pub fn build<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};

    let name = app.package_info().name.clone();
    let about = MenuItem::with_id(
        app,
        ABOUT_ID,
        about_label(&name, &crate::locale::current_language()),
        true,
        None::<&str>,
    )?;
    let submenu = Submenu::with_items(
        app,
        &name,
        true,
        &[
            &about,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    Menu::with_items(app, &[&submenu])
}

/// メニューの項目が選ばれたときの処理 (macOS のみ). 「〜について」なら, フォーカスのあるウィンドウへ通知する.
///
/// # Arguments
///
/// * `app` - アプリのハンドル.
/// * `id` - 選ばれた項目の ID.
// イベントの送信は Tauri のランタイムが要り, macOS だけで使うので, cargo test では検証できない.
#[cfg(not(tarpaulin_include))]
#[cfg(target_os = "macos")]
pub fn on_event<R: tauri::Runtime>(app: &tauri::AppHandle<R>, id: &str) {
    use tauri::{Emitter, Manager};

    if id == ABOUT_ID {
        // ウィンドウが複数あっても, 選んだ (フォーカスのある) ウィンドウだけに知らせる.
        let target = app
            .webview_windows()
            .into_values()
            .find(|window| window.is_focused().unwrap_or(false))
            .map_or_else(
                || crate::commands::window::MAIN_LABEL.to_string(),
                |window| window.label().to_string(),
            );
        if let Err(e) = app.emit_to(target, ABOUT_EVENT, ()) {
            log::error!("failed to emit the about event: {e}");
        }
    }
}

#[cfg(test)]
#[path = "../tests/unit/test_menu.rs"]
mod tests;
