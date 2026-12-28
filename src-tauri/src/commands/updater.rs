//! 新しいリリースをダウンロードするコマンド.

use tauri::{AppHandle, Runtime, State};
use tauri_plugin_updater::UpdaterExt;

use crate::updater::PendingUpdate;

/// 新しいリリースをダウンロードして, 署名を確かめます. 入れ替えは, アプリが終わるときに行います.
///
/// # Arguments
///
/// * `app` - アプリケーションのハンドル.
/// * `pending` - 入れ替えを待つ更新.
///
/// # Returns
///
/// 更新が見つからないとき, ダウンロードできないとき, 署名が合わないときは, その理由.
// 通信と, updater のプラグインが要るので, cargo test では検証できない.
#[cfg(not(tarpaulin_include))]
#[tauri::command]
#[specta::specta]
pub async fn download_update<R: Runtime>(
    app: AppHandle<R>,
    pending: State<'_, PendingUpdate>,
) -> Result<(), String> {
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "No update is available".to_string())?
        // 終わるときに入れ替えるので, Windows のインストーラーに起動し直させない
        .restart_after_install(false);
    let version = update.version.clone();
    if pending.has(&version) {
        return Ok(());
    }
    log::info!("Downloading the update: version={version}");
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    pending.set(
        version,
        Box::new(move || update.install(bytes).map_err(|e| e.to_string())),
    );
    Ok(())
}
