//! 最近開いたファイルの一覧の保存と, 起動時の読み込みを行うコマンド.
//!
//! 一覧は, 件数が多くなる (既定の上限は 300 件) ので, `config.json` とは別のファイル
//! (`<設定ディレクトリ>/rsfiler/recent_files.json`) に保存します.

use super::config::write_atomic;
use super::history::keep_latest;
use std::fs;
use std::path::{Path, PathBuf};

/// 最近開いたファイルの一覧のファイルのファイル名.
const RECENT_FILES_FILE: &str = "recent_files.json";

/// 最近開いたファイルの件数の上限の既定値 (`config.json` の `recent_files_limit` で変えられる).
pub const DEFAULT_RECENT_FILES_LIMIT: usize = 300;

/// 最近開いたファイルの一覧のファイルのパスを返します.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ.
///
/// # Returns
///
/// `<設定ディレクトリ>/rsfiler/recent_files.json`.
pub fn recent_files_path(config_dir: &Path) -> PathBuf {
    config_dir.join("rsfiler").join(RECENT_FILES_FILE)
}

/// パスのうち, 今はファイルとして無いものを返します.
///
/// # Arguments
///
/// * `paths` - 調べるパス.
///
/// # Returns
///
/// 無いファイルのパス (渡した順).
pub fn missing_files(paths: &[String]) -> Vec<String> {
    paths
        .iter()
        .filter(|p| !Path::new(p).is_file())
        .cloned()
        .collect()
}

/// 最近開いたファイルのうち, 今は無いものを返します.
///
/// ネットワークのドライブなどは確かめるのに時間がかかるので, 一覧の読み込みとは別に, 起動したあとで調べます.
/// 調べる間 (ディスク I/O) は, ブロッキング用のスレッドで実行し, IPC を処理するスレッドを塞ぎません.
///
/// # Arguments
///
/// * `paths` - 調べるファイルの絶対パス.
///
/// # Returns
///
/// 無いファイルのパス (渡した順).
#[tauri::command]
#[specta::specta]
pub async fn find_missing_files(paths: Vec<String>) -> Result<Vec<String>, String> {
    let missing = tauri::async_runtime::spawn_blocking(move || missing_files(&paths))
        .await
        .map_err(|e| e.to_string())?;
    for path in &missing {
        log::info!("Removing a missing file from the recent files: {}", path);
    }
    Ok(missing)
}

/// 設定ディレクトリから, 最近開いたファイルの一覧を読み込みます. 上限の件数までにします.
/// 起動を遅くしないため, ファイルが今もあるかは確かめません ([`find_missing_files`] で調べる).
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ. 取得できなかった場合は `None`.
/// * `limit` - 件数の上限.
///
/// # Returns
///
/// 一覧 (古い順). 設定ディレクトリやファイルが無い場合は空. 読み込めない場合や JSON の形式が不正な場合は,
/// エラー文字列を含む [`Err`].
pub fn load_recent_files_from(
    config_dir: Option<&Path>,
    limit: usize,
) -> Result<Vec<String>, String> {
    let Some(dir) = config_dir else {
        return Ok(Vec::new());
    };
    let path = recent_files_path(dir);
    let text = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Failed to read {}: {}", path.display(), e)),
    };
    let paths: Vec<String> =
        serde_json::from_str(&text).map_err(|e| format!("Invalid {}: {}", path.display(), e))?;
    Ok(keep_latest(paths, limit))
}

/// 設定ディレクトリへ, 最近開いたファイルの一覧を書き込みます. 親ディレクトリが無ければ作成します.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ. 取得できなかった場合は `None`.
/// * `paths` - 書き込む一覧 (古い順).
///
/// # Returns
///
/// 成功した場合は [`Ok(())`]. 設定ディレクトリを取得できない場合や, 書き込みに失敗した場合は,
/// エラー文字列を含む [`Err`].
pub fn save_recent_files_to(config_dir: Option<&Path>, paths: &[String]) -> Result<(), String> {
    let dir = config_dir.ok_or_else(|| "Config directory is not available".to_string())?;
    let text = serde_json::to_string(paths).map_err(|e| e.to_string())?;
    write_atomic(&recent_files_path(dir), text.as_bytes())
}

/// 設定ディレクトリから, 最近開いたファイルの一覧を読み込みます. 件数の上限は, `config.json` の
/// `recent_files_limit` を使います. `config.json` を読み込めない場合は, 既定値を使います.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ. 取得できなかった場合は `None`.
///
/// # Returns
///
/// 一覧 (古い順). 失敗した場合はエラー文字列を含む [`Err`].
pub fn load_recent_files_with_limit(config_dir: Option<&Path>) -> Result<Vec<String>, String> {
    let limit = super::config::load_config_from(config_dir)
        .map(|config| config.recent_files_limit)
        .unwrap_or(DEFAULT_RECENT_FILES_LIMIT);
    load_recent_files_from(config_dir, limit)
}

/// ユーザーの設定から, 最近開いたファイルの一覧を読み込みます.
///
/// # Returns
///
/// 一覧 (古い順). 保存されていない場合は空. 失敗した場合はエラー文字列を含む [`Err`].
// 実際のユーザーの設定ディレクトリを読むため, カバレッジの対象外にする (処理は load_recent_files_with_limit で検証する).
#[cfg(not(tarpaulin_include))]
#[tauri::command]
#[specta::specta]
pub async fn load_recent_files() -> Result<Vec<String>, String> {
    load_recent_files_with_limit(dirs::config_dir().as_deref()).inspect_err(|e| {
        log::error!("Failed to read the recent files: {}", e);
    })
}

/// ユーザーの設定へ, 最近開いたファイルの一覧を書き込みます.
///
/// # Arguments
///
/// * `paths` - 書き込む一覧 (古い順).
///
/// # Returns
///
/// 成功した場合は [`Ok(())`], 失敗した場合はエラー文字列を含む [`Err`].
// 実際のユーザーの設定ディレクトリへ書くため, カバレッジの対象外にする (ロジックは save_recent_files_to で検証する).
#[cfg(not(tarpaulin_include))]
#[tauri::command]
#[specta::specta]
pub async fn save_recent_files(paths: Vec<String>) -> Result<(), String> {
    save_recent_files_to(dirs::config_dir().as_deref(), &paths).inspect_err(|e| {
        log::error!("Failed to write the recent files: {}", e);
    })
}
