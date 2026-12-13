//! ネイティブのメニューバー (ヘルプ > 「〜について」) を作るモジュール.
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
///
/// # Returns
///
/// 「`<name>` について」.
pub fn about_label(name: &str) -> String {
    format!("{name} について")
}

/// メニューバーを作る.
///
/// macOS では, アプリのメニュー (「〜について」, 隠す, 終了) だけを作る. それ以外の OS では,
/// 「ヘルプ」のメニューに「〜について」を入れる. 編集のメニューは作らない (キー操作を横取りしないため).
///
/// # Arguments
///
/// * `app` - アプリのハンドル.
///
/// # Returns
///
/// 作ったメニュー.
// メニューは Tauri のランタイムが要るので, cargo test では検証できない.
#[cfg(not(tarpaulin_include))]
pub fn build<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    #[cfg(target_os = "macos")]
    use tauri::menu::PredefinedMenuItem;
    use tauri::menu::{Menu, MenuItem, Submenu};

    let name = app.package_info().name.clone();
    let about = MenuItem::with_id(app, ABOUT_ID, about_label(&name), true, None::<&str>)?;

    #[cfg(target_os = "macos")]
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
    #[cfg(not(target_os = "macos"))]
    let submenu = Submenu::with_items(app, "ヘルプ", true, &[&about])?;

    Menu::with_items(app, &[&submenu])
}

/// メニューの項目が選ばれたときの処理. 「〜について」なら, フロントエンドへ通知する.
///
/// # Arguments
///
/// * `app` - アプリのハンドル.
/// * `id` - 選ばれた項目の ID.
// イベントの送信は Tauri のランタイムが要るので, cargo test では検証できない.
#[cfg(not(tarpaulin_include))]
pub fn on_event<R: tauri::Runtime>(app: &tauri::AppHandle<R>, id: &str) {
    use tauri::Emitter;

    if id == ABOUT_ID {
        if let Err(e) = app.emit(ABOUT_EVENT, ()) {
            log::error!("failed to emit the about event: {e}");
        }
    }
}

#[cfg(test)]
#[path = "../tests/unit/test_menu.rs"]
mod tests;
