//! ディレクトリの移動履歴 (ペインごと) の保存と, 起動時の読み込みを行うコマンド.
//!
//! 履歴は, 件数が多くなる (既定の上限は 1000 件) ので, `config.json` とは別のファイル
//! (`<設定ディレクトリ>/rsfiler/history.json`) に保存します.

use super::config::write_atomic;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::fs;
use std::path::{Path, PathBuf};

/// 履歴のファイルのファイル名.
const HISTORY_FILE: &str = "history.json";

/// 履歴の件数の上限の既定値 (`config.json` の `history_limit` で変えられる).
pub const DEFAULT_HISTORY_LIMIT: usize = 1_000;

/// 左右のペインの, ディレクトリの移動履歴 (最後に移動した日時の古い順. 同じディレクトリは 1 つだけ).
#[derive(Serialize, Deserialize, Type, Clone, PartialEq, Debug, Default)]
#[serde(default)]
pub struct PaneHistory {
    /// 左ペインの履歴.
    pub left: Vec<String>,
    /// 右ペインの履歴.
    pub right: Vec<String>,
}

/// 履歴のファイルのパスを返します.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ.
///
/// # Returns
///
/// `<設定ディレクトリ>/rsfiler/history.json`.
pub fn history_path(config_dir: &Path) -> PathBuf {
    config_dir.join("rsfiler").join(HISTORY_FILE)
}

/// 新しい方から, 上限の件数までを残します.
///
/// # Arguments
///
/// * `paths` - 一覧 (古い順).
/// * `limit` - 件数の上限. 0 の場合は 1 として扱う (今のディレクトリの分).
///
/// # Returns
///
/// 残した一覧 (古い順).
pub fn keep_latest(mut paths: Vec<String>, limit: usize) -> Vec<String> {
    let limit = limit.max(1);
    if paths.len() > limit {
        paths.drain(..paths.len() - limit);
    }
    paths
}

/// パスのうち, 今はディレクトリとして無いものを返します.
///
/// # Arguments
///
/// * `paths` - 調べるパス.
///
/// # Returns
///
/// 無いディレクトリのパス (渡した順).
pub fn missing_directories(paths: &[String]) -> Vec<String> {
    paths
        .iter()
        .filter(|p| !Path::new(p).is_dir())
        .cloned()
        .collect()
}

/// 履歴のディレクトリのうち, 今は無いものを返します.
///
/// ネットワークのドライブなどは確かめるのに時間がかかるので, 履歴の読み込みとは別に, 起動したあとで調べます.
/// 調べる間 (ディスク I/O) は, ブロッキング用のスレッドで実行し, IPC を処理するスレッドを塞ぎません.
///
/// # Arguments
///
/// * `paths` - 調べるディレクトリの絶対パス.
///
/// # Returns
///
/// 無いディレクトリのパス (渡した順).
#[tauri::command]
#[specta::specta]
pub async fn find_missing_directories(paths: Vec<String>) -> Result<Vec<String>, String> {
    let missing = tauri::async_runtime::spawn_blocking(move || missing_directories(&paths))
        .await
        .map_err(|e| e.to_string())?;
    for path in &missing {
        log::info!("Removing a missing directory from the history: {}", path);
    }
    Ok(missing)
}

/// 設定ディレクトリから履歴を読み込みます. 上限の件数までにします.
/// 起動を遅くしないため, ディレクトリが今もあるかは確かめません ([`find_missing_directories`] で調べる).
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ. 取得できなかった場合は `None`.
/// * `limit` - 件数の上限 (ペインごと).
///
/// # Returns
///
/// 履歴. 設定ディレクトリやファイルが無い場合は空. 読み込めない場合や JSON の形式が不正な場合は,
/// エラー文字列を含む [`Err`].
pub fn load_history_from(config_dir: Option<&Path>, limit: usize) -> Result<PaneHistory, String> {
    let Some(dir) = config_dir else {
        return Ok(PaneHistory::default());
    };
    let path = history_path(dir);
    let text = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(PaneHistory::default()),
        Err(e) => return Err(format!("Failed to read {}: {}", path.display(), e)),
    };
    let history: PaneHistory =
        serde_json::from_str(&text).map_err(|e| format!("Invalid {}: {}", path.display(), e))?;
    Ok(PaneHistory {
        left: keep_latest(history.left, limit),
        right: keep_latest(history.right, limit),
    })
}

/// 設定ディレクトリへ履歴を書き込みます. 親ディレクトリが無ければ作成します.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ. 取得できなかった場合は `None`.
/// * `history` - 書き込む履歴.
///
/// # Returns
///
/// 成功した場合は [`Ok(())`]. 設定ディレクトリを取得できない場合や, 書き込みに失敗した場合は,
/// エラー文字列を含む [`Err`].
pub fn save_history_to(config_dir: Option<&Path>, history: &PaneHistory) -> Result<(), String> {
    let dir = config_dir.ok_or_else(|| "Config directory is not available".to_string())?;
    // 件数が多いので整形せずに書く. 途中で落ちても壊れないように, 一時ファイルから置き換える.
    let text = serde_json::to_string(history).map_err(|e| e.to_string())?;
    write_atomic(&history_path(dir), text.as_bytes())
}

/// 設定ディレクトリから履歴を読み込みます. 件数の上限は, `config.json` の `history_limit` を使います.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ. 取得できなかった場合は `None`.
///
/// # Returns
///
/// 履歴. 保存されていない場合は空. 失敗した場合はエラー文字列を含む [`Err`].
/// `config.json` を読み込めない場合は, 上限を既定値 (`DEFAULT_HISTORY_LIMIT`) にして読み込みます.
fn load_history_with_limit(config_dir: Option<&Path>) -> Result<PaneHistory, String> {
    let limit = super::config::load_config_from(config_dir)
        .map(|config| config.history_limit)
        .unwrap_or(DEFAULT_HISTORY_LIMIT);
    load_history_from(config_dir, limit).inspect_err(|e| {
        log::error!(
            "Failed to read the navigation history: {} ({:?})",
            e,
            dirs::config_dir()
        );
    })
}

/// ユーザーの設定から履歴を読み込みます. `config.json` の `history_limit` の件数までにします.
///
/// # Returns
///
/// 履歴. 保存されていない場合は空. 失敗した場合はエラー文字列を含む [`Err`].
// 実際のユーザーの設定ディレクトリを読むため, カバレッジの対象外にする (処理は load_history_with_limit で検証する).
#[cfg(not(tarpaulin_include))]
#[tauri::command]
#[specta::specta]
pub async fn load_history() -> Result<PaneHistory, String> {
    load_history_with_limit(dirs::config_dir().as_deref())
}

/// ユーザーの設定へ, 履歴を書き込みます.
///
/// 件数が多いと書き込みに時間がかかるので, 画面を止めないように, 非同期のコマンドにします.
///
/// # Arguments
///
/// * `history` - 書き込む履歴.
///
/// # Returns
///
/// 成功した場合は [`Ok(())`], 失敗した場合はエラー文字列を含む [`Err`].
// 実際のユーザーの設定ディレクトリへ書くため, カバレッジの対象外にする (ロジックは save_history_to で検証する).
#[cfg(not(tarpaulin_include))]
#[tauri::command]
#[specta::specta]
pub async fn save_history(history: PaneHistory) -> Result<(), String> {
    save_history_to(dirs::config_dir().as_deref(), &history).inspect_err(|e| {
        log::error!(
            "Failed to write the navigation history: {} ({:?})",
            e,
            dirs::config_dir()
        );
    })
}

#[cfg(test)]
#[path = "../../tests/unit/commands/test_history.rs"]
mod tests;
