//! ファイルパスのクリップボード操作.
//!
//! ファイルは, OS 標準のファイルリスト形式 (Windows は `CF_HDROP`, macOS は `NSURL`, Linux は
//! `text/uri-list` と GNOME の形式) でクリップボードへ入れるので, OS のファイルマネージャとコピー・貼り付けができます.
//! 文字の区切りを使わないので, `;` や改行を含む名前もそのまま扱えます.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::Serialize;
use specta::Type;

/// Linux のファイルリストの形式.
#[cfg(target_os = "linux")]
#[path = "clipboard_linux.rs"]
mod linux;

/// クリップボードのファイルのパスと, 切り取りかどうか (形式が伝えない場合は [`None`]).
type FileList = (Vec<String>, Option<bool>);

/// 切り取ったパス. Linux 以外は, クリップボードに操作の種類を入れないので, アプリの中で覚える
/// (同じプロセスのウィンドウで共有する).
static CUT_FILES: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// クリップボードから読んだファイル.
#[derive(Debug, PartialEq, Serialize, Type)]
pub struct ClipboardFiles {
    /// ファイルパスのリスト.
    pub paths: Vec<String>,
    /// このアプリで切り取ったものかどうか (貼り付けで移動する).
    pub cut: bool,
}

/// クリップボードの操作を行うトレイト. テストでは, 実際のクリップボードの代わりを渡す.
trait SystemClipboard {
    /// 文字列をクリップボードへ入れます.
    ///
    /// # Arguments
    ///
    /// * `text` - 入れる文字列.
    ///
    /// # Returns
    ///
    /// 成功した場合は [`Ok`]. 失敗した場合はエラー文字列を含む [`Err`].
    fn set_text(&self, text: String) -> Result<(), String>;

    /// クリップボードの文字列を読み取ります.
    ///
    /// # Returns
    ///
    /// 文字列. 文字列が無い場合は空. 失敗した場合はエラー文字列を含む [`Err`].
    fn get_text(&self) -> Result<String, String>;

    /// ファイルリストをクリップボードへ入れます.
    ///
    /// # Arguments
    ///
    /// * `paths` - 入れるファイルパスのリスト.
    /// * `cut` - 切り取りの場合は `true` (伝えられる形式がある OS だけで使う).
    ///
    /// # Returns
    ///
    /// 成功した場合は [`Ok`]. 失敗した場合はエラー文字列を含む [`Err`].
    fn set_file_list(&self, paths: &[String], cut: bool) -> Result<(), String>;

    /// クリップボードのファイルリストを読み取ります.
    ///
    /// # Returns
    ///
    /// ファイルパスのリストと, 切り取りかどうか. ファイルリストが無い場合は空.
    /// 失敗した場合はエラー文字列を含む [`Err`].
    fn get_file_list(&self) -> Result<FileList, String>;
}

/// 実際の OS のクリップボード.
// OS のクリップボード (arboard) を読み書きするだけのもので, cargo test では使えないため,
// カバレッジの対象外にする (パスの扱いは copy_files_with / read_files_with で検証する).
#[cfg(not(tarpaulin_include))]
struct OsClipboard;

#[cfg(not(tarpaulin_include))]
impl OsClipboard {
    /// クリップボードを使います.
    ///
    /// Linux では, 入れた側がクリップボードを閉じると, 中身が消えることがあるので
    /// (クリップボードの管理ソフトが無い場合など), 1 度開いたら, アプリの終了まで開いたままにします.
    ///
    /// # Arguments
    ///
    /// * `action` - クリップボードを使う関数.
    ///
    /// # Returns
    ///
    /// `action` の結果. 開けない場合はエラー文字列を含む [`Err`].
    fn with<T>(action: impl FnOnce(&mut arboard::Clipboard) -> T) -> Result<T, String> {
        static CLIPBOARD: Mutex<Option<arboard::Clipboard>> = Mutex::new(None);
        let mut opened = CLIPBOARD.lock().unwrap_or_else(PoisonError::into_inner);
        let clipboard = match opened.as_mut() {
            Some(clipboard) => clipboard,
            None => opened.insert(
                arboard::Clipboard::new()
                    .map_err(|e| format!("Failed to access clipboard: {}", e))?,
            ),
        };
        Ok(action(clipboard))
    }
}

#[cfg(not(tarpaulin_include))]
impl SystemClipboard for OsClipboard {
    fn set_text(&self, text: String) -> Result<(), String> {
        Self::with(|c| c.set_text(text))?.map_err(|e| format!("Failed to copy: {}", e))
    }

    fn get_text(&self) -> Result<String, String> {
        match Self::with(|c| c.get_text())? {
            Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
            result => result.map_err(|e| format!("Failed to read clipboard: {}", e)),
        }
    }

    #[cfg(target_os = "linux")]
    fn set_file_list(&self, paths: &[String], cut: bool) -> Result<(), String> {
        linux::set_files(paths, cut)
    }

    #[cfg(target_os = "linux")]
    fn get_file_list(&self) -> Result<FileList, String> {
        Ok(linux::get_files())
    }

    #[cfg(not(target_os = "linux"))]
    fn set_file_list(&self, paths: &[String], _cut: bool) -> Result<(), String> {
        Self::with(|c| c.set().file_list(paths))?.map_err(|e| format!("Failed to copy: {}", e))
    }

    #[cfg(not(target_os = "linux"))]
    fn get_file_list(&self) -> Result<FileList, String> {
        match Self::with(|c| c.get().file_list())? {
            Ok(paths) => Ok((
                paths
                    .iter()
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect(),
                None,
            )),
            Err(arboard::Error::ContentNotAvailable) => Ok((Vec::new(), None)),
            Err(e) => Err(format!("Failed to read clipboard: {}", e)),
        }
    }
}

/// パスにエントリがあるかを判定します. シンボリックリンクは, リンク先が無くても `true`.
///
/// # Arguments
///
/// * `path` - 対象のパス.
///
/// # Returns
///
/// エントリがある場合は `true`.
fn entry_exists(path: &str) -> bool {
    !path.is_empty() && fs::symlink_metadata(Path::new(path)).is_ok()
}

/// 存在するパスだけを, ファイルリストとしてクリップボードへ入れます.
///
/// # Arguments
///
/// * `clipboard` - 書き込むクリップボード.
/// * `paths` - コピーするファイルパスのリスト.
/// * `cut` - 切り取りの場合は `true`.
///
/// # Returns
///
/// 成功した場合は [`Ok`]. パスが無い場合, 存在するパスが無い場合, 書き込みに失敗した場合は,
/// エラー文字列を含む [`Err`].
fn copy_files_with(
    clipboard: &dyn SystemClipboard,
    paths: Vec<String>,
    cut: bool,
) -> Result<(), String> {
    if paths.is_empty() {
        return Err("No files to copy".to_string());
    }
    let existing: Vec<String> = paths.into_iter().filter(|p| entry_exists(p)).collect();
    if existing.is_empty() {
        return Err("No existing files to copy".to_string());
    }
    clipboard.set_file_list(&existing, cut)
}

/// クリップボードの文字列から, パスを取り出します (`M-w` でコピーしたフルパスなど).
///
/// 文字列 (末尾の改行を除く) 全体が 1 つのパスとして存在すれば, それを使います. そうでなければ,
/// 1 行を 1 つのパスとして扱います.
///
/// # Arguments
///
/// * `text` - クリップボードの文字列.
///
/// # Returns
///
/// パスの候補 (存在するかは確かめていない). 空の文字列の場合は空.
fn paths_from_text(text: &str) -> Vec<String> {
    let whole = text.trim_end_matches(['\r', '\n']);
    if whole.is_empty() {
        return Vec::new();
    }
    if entry_exists(whole) {
        return vec![whole.to_string()];
    }
    whole
        .lines()
        .map(|line| line.trim_end_matches('\r').to_string())
        .collect()
}

/// クリップボードから, 存在するパスだけを取り出します.
///
/// ファイルリストがあればそれを, 無ければ文字列のパス (`paths_from_text`) を読みます.
///
/// # Arguments
///
/// * `clipboard` - 読み取るクリップボード.
///
/// # Returns
///
/// ファイルパスのリストと, 切り取りかどうか. クリップボードが空の場合, 存在するパスが無い場合,
/// 読み取りに失敗した場合は, エラー文字列を含む [`Err`].
fn read_files_with(clipboard: &dyn SystemClipboard) -> Result<FileList, String> {
    let (mut paths, cut) = clipboard.get_file_list()?;
    if paths.is_empty() {
        paths = paths_from_text(&clipboard.get_text()?);
    }
    if paths.is_empty() {
        return Err("Clipboard is empty".to_string());
    }
    let existing: Vec<String> = paths.into_iter().filter(|p| entry_exists(p)).collect();
    if existing.is_empty() {
        Err("No valid file paths in clipboard".to_string())
    } else {
        Ok((existing, cut))
    }
}

/// 文字列を, そのままクリップボードへ入れます (空の文字列は入れません).
///
/// # Arguments
///
/// * `clipboard` - 書き込むクリップボード.
/// * `text` - コピーする文字列.
///
/// # Returns
///
/// 成功した場合は [`Ok`]. 空の場合や書き込みに失敗した場合は, エラー文字列を含む [`Err`].
fn copy_text_with(clipboard: &dyn SystemClipboard, text: String) -> Result<(), String> {
    check_text(&text)?;
    clipboard.set_text(text)
}

/// ファイルをクリップボードへ入れ, 切り取りかどうかを覚えます.
///
/// # Arguments
///
/// * `clipboard` - 書き込むクリップボード.
/// * `store` - 切り取ったパスを覚える場所.
/// * `paths` - ファイルパスのリスト.
/// * `cut` - 切り取りの場合は `true`. コピーなら, 覚えていたものを忘れる.
///
/// # Returns
///
/// 成功した場合は [`Ok`]. 失敗した場合は [`copy_files_with`] のエラー.
fn set_files_with(
    clipboard: &dyn SystemClipboard,
    store: &Mutex<Vec<String>>,
    paths: Vec<String>,
    cut: bool,
) -> Result<(), String> {
    copy_files_with(clipboard, paths.clone(), cut)?;
    let mut stored = store.lock().unwrap_or_else(PoisonError::into_inner);
    *stored = if cut { paths } else { Vec::new() };
    Ok(())
}

/// クリップボードのファイルを読み, 切り取ったものかを判定します.
///
/// クリップボードの形式が操作の種類を伝える場合は, それに従います (ほかのアプリの切り取りも移動になる).
/// 伝えない場合は, アプリで覚えたものと比べます.
/// クリップボードは, リンクの先の実体のパスを返すことがあるので, 実体のパスで比べます.
/// 切り取ったものなら, 覚えておいたパスを返します (リンク先ではなく, 切り取ったリンクを移すため).
///
/// # Arguments
///
/// * `clipboard` - 読み取るクリップボード.
/// * `store` - 切り取ったパスを覚えた場所.
///
/// # Returns
///
/// ファイルと操作の種類. 失敗した場合は [`read_files_with`] のエラー.
fn get_files_with(
    clipboard: &dyn SystemClipboard,
    store: &Mutex<Vec<String>>,
) -> Result<ClipboardFiles, String> {
    let (paths, known) = read_files_with(clipboard)?;
    if let Some(cut) = known {
        return Ok(ClipboardFiles { paths, cut });
    }
    let cut: Vec<String> = store
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .iter()
        .filter(|p| entry_exists(p))
        .cloned()
        .collect();
    if !cut.is_empty() && real_paths(&cut) == real_paths(&paths) {
        return Ok(ClipboardFiles {
            paths: cut,
            cut: true,
        });
    }
    Ok(ClipboardFiles { paths, cut: false })
}

/// 比べるために, 実体のパスを並べ替えて返します (分からないものは, そのまま).
///
/// # Arguments
///
/// * `paths` - パスのリスト.
///
/// # Returns
///
/// 並べ替えた実体のパス.
fn real_paths(paths: &[String]) -> Vec<PathBuf> {
    let mut real: Vec<PathBuf> = paths
        .iter()
        .map(|p| fs::canonicalize(p).unwrap_or_else(|_| PathBuf::from(p)))
        .collect();
    real.sort();
    real
}

/// ファイルをシステムのクリップボードへ入れます.
///
/// # Arguments
///
/// * `paths` - ファイルパスのリスト.
/// * `cut` - 切り取りの場合は `true`.
///
/// # Returns
///
/// 成功した場合は [`Ok`]. 失敗した場合はエラー文字列を含む [`Err`].
// 実際のクリップボードを書き換えるため, カバレッジの対象外にする (ロジックは set_files_with で検証する).
#[tauri::command]
#[specta::specta]
#[cfg(not(tarpaulin_include))]
pub fn copy_files_to_clipboard(paths: Vec<String>, cut: bool) -> Result<(), String> {
    set_files_with(&OsClipboard, &CUT_FILES, paths, cut)
}

/// クリップボードからファイルリストを読み取ります.
///
/// # Returns
///
/// ファイルと操作の種類. クリップボードが空またはファイルを含まない場合はエラー.
// 実際のクリップボードを読むため, カバレッジの対象外にする (ロジックは get_files_with で検証する).
#[tauri::command]
#[specta::specta]
#[cfg(not(tarpaulin_include))]
pub fn read_clipboard_files() -> Result<ClipboardFiles, String> {
    get_files_with(&OsClipboard, &CUT_FILES)
}

/// クリップボードへ入れる文字列を確かめます (空の文字列は入れません).
///
/// # Arguments
///
/// * `text` - クリップボードへ入れる文字列.
///
/// # Returns
///
/// 入れてよい場合は [`Ok`]. 空の場合はエラー文字列を含む [`Err`].
pub fn check_text(text: &str) -> Result<(), String> {
    if text.is_empty() {
        return Err("No text to copy".to_string());
    }
    Ok(())
}

/// 文字列 (フルパスや名前) を, そのままクリップボードへコピーします.
///
/// ファイルのコピー (`copy_files_to_clipboard`) とは違い, パスの存在は確かめません.
///
/// # Arguments
///
/// * `text` - コピーする文字列.
///
/// # Returns
///
/// 成功した場合は [`Ok`]. 失敗した場合はエラー文字列を含む [`Err`].
// 実際のクリップボードを書き換えるため, カバレッジの対象外にする (ロジックは copy_text_with で検証する).
#[tauri::command]
#[specta::specta]
#[cfg(not(tarpaulin_include))]
pub fn copy_text_to_clipboard(text: String) -> Result<(), String> {
    copy_text_with(&OsClipboard, text)
}

#[cfg(test)]
#[path = "../../tests/unit/commands/test_clipboard.rs"]
mod tests;
