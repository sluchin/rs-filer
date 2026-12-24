//! 設定ファイル (キーマップ・アプリ設定) の読み込み・書き込みを行うコマンド.

use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

/// キーマップ設定ファイルのファイル名.
const KEYMAP_FILE: &str = "keymap.json";
/// アプリ設定ファイルのファイル名.
const CONFIG_FILE: &str = "config.json";

/// キーマップ設定ファイルのパスを返します.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ.
///
/// # Returns
///
/// `<設定ディレクトリ>/rsfiler/keymap.json`.
fn keymap_path(config_dir: &Path) -> PathBuf {
    config_dir.join("rsfiler").join(KEYMAP_FILE)
}

/// キーマップ設定ファイルを読み込みます.
///
/// ファイルは, キーの並び (`"C-x C-f"`) から, コマンド名への対応を表す JSON のオブジェクトです.
/// 値を `null` にすると, そのキーの割り当てを解除します.
///
/// # Arguments
///
/// * `path` - 設定ファイルのパス.
///
/// # Returns
///
/// 割り当ての一覧. ファイルが無い場合は空. 読み込めない場合や JSON の形式が不正な場合は,
/// エラー文字列を含む [`Err`].
fn read_keymap(path: &Path) -> Result<HashMap<String, Option<String>>, String> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(HashMap::new()),
        Err(e) => return Err(format!("Failed to read {}: {}", path.display(), e)),
    };
    serde_json::from_str(&text).map_err(|e| format!("Invalid {}: {}", path.display(), e))
}

/// 設定ディレクトリからキーマップ設定を読み込みます.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ. 取得できなかった場合は `None`.
///
/// # Returns
///
/// 割り当ての一覧. 設定ディレクトリが無い場合やファイルが無い場合は空.
/// 失敗した場合はエラー文字列を含む [`Err`].
fn load_keymap_from(config_dir: Option<&Path>) -> Result<HashMap<String, Option<String>>, String> {
    match config_dir {
        Some(dir) => read_keymap(&keymap_path(dir)),
        None => Ok(HashMap::new()),
    }
}

/// ユーザーのキーマップ設定を読み込みます.
///
/// # Returns
///
/// 割り当ての一覧. 設定ファイルが無い場合は空. 失敗した場合はエラー文字列を含む [`Err`].
// 実際のユーザーの設定ディレクトリを読むため, カバレッジの対象外にする (ロジックは load_keymap_from で検証する).
#[cfg(not(tarpaulin_include))]
#[tauri::command(async)]
#[specta::specta]
pub fn load_keymap() -> Result<HashMap<String, Option<String>>, String> {
    load_keymap_from(dirs::config_dir().as_deref()).inspect_err(|e| {
        log::error!(
            "Failed to read the keymap settings: {} ({:?})",
            e,
            dirs::config_dir()
        );
    })
}

/// テーマ (配色).
#[derive(Serialize, Deserialize, Type, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    /// xyzzy クラシック風の配色 (既定).
    Classic,
    /// 暗い配色.
    Dark,
}

/// フォントサイズ.
#[derive(Serialize, Deserialize, Type, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum FontSize {
    /// 小.
    Small,
    /// 中 (既定).
    Medium,
    /// 大.
    Large,
}

/// ファイル一覧の列幅設定.
#[derive(Serialize, Deserialize, Type, Clone, PartialEq, Debug, Default)]
pub struct ColumnWidths {
    /// ファイル名の列の幅 (px).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub col_name: Option<u32>,
    /// 種類の列の幅 (px).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub col_kind: Option<u32>,
    /// サイズの列の幅 (px).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub col_size: Option<u32>,
    /// 更新日時の列の幅 (px).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub col_date: Option<u32>,
    /// 属性の列の幅 (px).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub col_attr: Option<u32>,
}

/// ペイン毎の列幅設定.
#[derive(Serialize, Deserialize, Type, Clone, PartialEq, Debug, Default)]
pub struct PaneColumnWidths {
    /// 左ペインの列幅.
    #[serde(default)]
    pub left: ColumnWidths,
    /// 右ペインの列幅.
    #[serde(default)]
    pub right: ColumnWidths,
}

/// 1 つのタブの, 左右のペインのディレクトリ.
#[derive(Serialize, Deserialize, Type, Clone, PartialEq, Debug, Default)]
pub struct TabPaths {
    /// 左ペインのディレクトリ.
    pub left: String,
    /// 右ペインのディレクトリ.
    pub right: String,
}

/// 前回終了時の, 左右のペインのディレクトリと, タブ (起動時に復元する).
#[derive(Serialize, Deserialize, Type, Clone, PartialEq, Debug, Default)]
pub struct LastPaths {
    /// 今のタブの左ペインのディレクトリ.
    pub left: String,
    /// 今のタブの右ペインのディレクトリ.
    pub right: String,
    /// 全てのタブの, 左右のペインのディレクトリ (左から順). タブを保存しない書き込みでは `None`
    /// (保存されている値を残す).
    #[serde(default)]
    pub tabs: Option<Vec<TabPaths>>,
    /// 今のタブの番号 (0 から). `tabs` と一緒に保存する.
    #[serde(default)]
    pub active_tab: Option<u32>,
}

/// アプリケーションの設定.
#[derive(Serialize, Deserialize, Type, Clone, PartialEq, Debug)]
#[serde(default)]
pub struct AppConfig {
    /// テーマ.
    pub theme: Theme,
    /// フォントサイズ.
    pub font_size: FontSize,
    /// エディタのコマンド. 指定が無い場合は環境変数 `VISUAL` / `EDITOR` を使う.
    pub editor: Option<String>,
    /// ターミナルのコマンド. 指定が無い場合は OS ごとの既定のターミナルを順に試す.
    pub terminal: Option<String>,
    /// ファイル一覧の列幅 (ペイン毎).
    #[serde(default)]
    pub pane_column_widths: PaneColumnWidths,
    /// ディレクトリごとの列幅 (キーはディレクトリのパス). あれば, ペイン毎の列幅より優先する.
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub dir_column_widths: HashMap<String, ColumnWidths>,
    /// 一覧の列を左から並べた順序 (`col_name` などの列の名前). 空は既定の順序.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub column_order: Vec<String>,
    /// 前回終了時の, 左右のペインのディレクトリ. 保存されていない場合は `None`.
    /// `save_last_paths` が書き込む. `save_config` では上書きしない.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_paths: Option<LastPaths>,
    /// ディレクトリの移動履歴の, ペインごとの件数の上限 (既定は 1000). 超えたら古い方から捨てる.
    /// 利用者が `config.json` を書き換えて変える. `save_config` では上書きしない.
    pub history_limit: usize,
    /// 最近開いたファイルの件数の上限 (既定は 300). 超えたら古い方から捨てる.
    /// 利用者が `config.json` を書き換えて変える. `save_config` では上書きしない.
    pub recent_files_limit: usize,
    /// ブックマークしたディレクトリ. 一度も保存していない場合は `None` (以前の版が localStorage に
    /// 保存したものを, フロントエンドが取り込むため, 空の一覧と区別する).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bookmarks: Option<Vec<String>>,
    /// お気に入りに登録したファイル (登録した順). 登録がなければ空.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub favorites: Vec<String>,
    /// 起動のときに, 新しいリリースがあるかを GitHub に問い合わせて, 知らせるか.
    /// 利用者が `config.json` を書き換えて変える. `save_config` では上書きしない.
    pub check_for_updates: bool,
}

impl Default for AppConfig {
    fn default() -> Self {
        AppConfig {
            theme: Theme::Classic,
            font_size: FontSize::Medium,
            editor: None,
            terminal: None,
            pane_column_widths: PaneColumnWidths::default(),
            dir_column_widths: HashMap::new(),
            column_order: Vec::new(),
            last_paths: None,
            history_limit: super::history::DEFAULT_HISTORY_LIMIT,
            recent_files_limit: super::recent::DEFAULT_RECENT_FILES_LIMIT,
            bookmarks: None,
            favorites: Vec::new(),
            check_for_updates: true,
        }
    }
}

/// アプリ設定ファイルのパスを返します.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ.
///
/// # Returns
///
/// `<設定ディレクトリ>/rsfiler/config.json`.
fn config_path(config_dir: &Path) -> PathBuf {
    config_dir.join("rsfiler").join(CONFIG_FILE)
}

/// アプリ設定ファイルを読み込みます. 個々の項目が無い場合は, その項目だけ既定値を使います.
///
/// # Arguments
///
/// * `path` - 設定ファイルのパス.
///
/// # Returns
///
/// 設定. ファイルが無い場合は既定値. 読み込めない場合や JSON の形式が不正な場合は,
/// エラー文字列を含む [`Err`].
fn read_config(path: &Path) -> Result<AppConfig, String> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(AppConfig::default()),
        Err(e) => return Err(format!("Failed to read {}: {}", path.display(), e)),
    };
    serde_json::from_str(&text).map_err(|e| format!("Invalid {}: {}", path.display(), e))
}

/// 設定ファイルの読み込み・変更・書き込みを, 1 つずつ行うための排他制御.
///
/// 設定ファイルは, 画面の設定・ウィンドウの状態・前回のディレクトリを, それぞれ読み込んで一部を変えて
/// 書き戻します. コマンドは別々のスレッドで動くため, 同時に動くと, 片方の変更が失われます.
static CONFIG_LOCK: Mutex<()> = Mutex::new(());

/// 設定ファイルの排他制御を取得します. 他のスレッドが取得中なら, 解放されるまで待ちます.
///
/// # Returns
///
/// 解放するまで, 他のスレッドを待たせるガード. 他のスレッドがパニックしていても, 取得します
/// (守っているのはファイルで, メモリ上の値ではないため).
fn lock_config() -> MutexGuard<'static, ()> {
    CONFIG_LOCK.lock().unwrap_or_else(PoisonError::into_inner)
}

/// 一時ファイルの名前を, 重ならないようにするための通し番号.
static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// ファイルを, 一時ファイルに書いてから名前の変更で置き換えて, 書き込みます.
///
/// 書き込みの途中でアプリが落ちても, 元のファイルが壊れたり空になったりしません.
/// 親ディレクトリが無ければ作成します.
///
/// # Arguments
///
/// * `path` - 書き込むファイルのパス.
/// * `contents` - 書き込む内容.
///
/// # Returns
///
/// 成功した場合は [`Ok(())`], 失敗した場合はエラー文字列を含む [`Err`] (一時ファイルは消す).
pub(crate) fn write_atomic(path: &Path, contents: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let temp = path.with_file_name(format!(
        ".{}.{}-{}.tmp",
        name,
        std::process::id(),
        TEMP_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    let result = fs::write(&temp, contents).and_then(|()| fs::rename(&temp, path));
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result.map_err(|e| e.to_string())
}

/// アプリ設定ファイルを書き込みます (途中で落ちても壊れないように). 親ディレクトリが無ければ作成します.
///
/// # Arguments
///
/// * `path` - 設定ファイルのパス.
/// * `config` - 書き込む設定.
///
/// # Returns
///
/// 成功した場合は [`Ok(())`], 失敗した場合はエラー文字列を含む [`Err`].
fn write_config(path: &Path, config: &AppConfig) -> Result<(), String> {
    let text = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    write_atomic(path, text.as_bytes())
}

/// 設定ディレクトリからアプリ設定を読み込みます.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ. 取得できなかった場合は `None`.
///
/// # Returns
///
/// 設定. 設定ディレクトリやファイルが無い場合は既定値. 失敗した場合はエラー文字列を含む [`Err`].
pub fn load_config_from(config_dir: Option<&Path>) -> Result<AppConfig, String> {
    match config_dir {
        Some(dir) => read_config(&config_path(dir)),
        None => Ok(AppConfig::default()),
    }
}

/// 設定ディレクトリへアプリ設定を書き込みます.
///
/// 前回のディレクトリ (`last_paths`) は, 別に書くものなので,
/// 渡された設定の値ではなく, 保存されている値を残します (フロントエンドが読み込んだ古い値で, 上書きしないため).
/// 履歴の件数の上限 (`history_limit`) と, 最近開いたファイルの件数の上限 (`recent_files_limit`) も, 利用者が書き換えるものなので, 保存されている値を残します.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ.
/// * `config` - 書き込む設定.
///
/// # Returns
///
/// 成功した場合は [`Ok(())`], 設定ディレクトリを取得できない場合や書き込みに失敗した場合は
/// エラー文字列を含む [`Err`].
pub fn save_config_to(config_dir: Option<&Path>, config: &AppConfig) -> Result<(), String> {
    let _guard = lock_config();
    let dir = config_dir.ok_or_else(|| "Config directory is not available".to_string())?;
    let path = config_path(dir);
    let mut merged = config.clone();
    let saved = read_config(&path).ok();
    if let Some(saved) = &saved {
        merged.history_limit = saved.history_limit;
        merged.recent_files_limit = saved.recent_files_limit;
        merged.check_for_updates = saved.check_for_updates;
    }
    merged.last_paths = saved.and_then(|saved| saved.last_paths);
    write_config(&path, &merged)
}

/// 設定ディレクトリの設定ファイルへ, 前回のディレクトリだけを書き込みます. 他の項目は変えません.
///
/// # Arguments
///
/// * `config_dir` - OS の設定ディレクトリ. 取得できなかった場合は `None`.
/// * `paths` - 書き込む左右のペインのディレクトリ.
///
/// # Returns
///
/// 成功した場合は [`Ok(())`]. 設定ディレクトリを取得できない場合, 既存の設定が読み込めない場合
/// (壊れた設定を上書きしないため), 書き込みに失敗した場合は, エラー文字列を含む [`Err`].
fn save_last_paths_to(config_dir: Option<&Path>, paths: &LastPaths) -> Result<(), String> {
    let _guard = lock_config();
    let dir = config_dir.ok_or_else(|| "Config directory is not available".to_string())?;
    let path = config_path(dir);
    let mut config = read_config(&path)?;
    let mut paths = paths.clone();
    if paths.tabs.is_none() {
        // ディレクトリだけの書き込み (タブの一覧を知らない側) は, 保存されているタブを残す.
        if let Some(old) = &config.last_paths {
            paths.tabs = old.tabs.clone();
            paths.active_tab = old.active_tab;
        }
    }
    config.last_paths = Some(paths);
    write_config(&path, &config)
}

/// ユーザーの設定へ, 左右のペインのディレクトリを書き込みます.
///
/// # Arguments
///
/// * `paths` - 書き込む左右のペインのディレクトリ.
///
/// # Returns
///
/// 成功した場合は [`Ok(())`], 失敗した場合はエラー文字列を含む [`Err`].
// 実際のユーザーの設定ディレクトリへ書くため, カバレッジの対象外にする (ロジックは save_last_paths_to で検証する).
#[cfg(not(tarpaulin_include))]
#[tauri::command(async)]
#[specta::specta]
pub fn save_last_paths(paths: LastPaths) -> Result<(), String> {
    save_last_paths_to(dirs::config_dir().as_deref(), &paths).inspect_err(|e| {
        log::error!(
            "Failed to write the last directory: {} ({:?})",
            e,
            dirs::config_dir()
        );
    })
}

/// ユーザーのアプリ設定を読み込みます.
///
/// # Returns
///
/// 設定. 設定ファイルが無い場合は既定値. 失敗した場合はエラー文字列を含む [`Err`].
// 実際のユーザーの設定ディレクトリを読むため, カバレッジの対象外にする (ロジックは load_config_from で検証する).
#[cfg(not(tarpaulin_include))]
#[tauri::command(async)]
#[specta::specta]
pub fn load_config() -> Result<AppConfig, String> {
    load_config_from(dirs::config_dir().as_deref()).inspect_err(|e| {
        log::error!(
            "Failed to read the app settings: {} ({:?})",
            e,
            dirs::config_dir()
        );
    })
}

/// ユーザーのアプリ設定を書き込みます.
///
/// # Arguments
///
/// * `config` - 書き込む設定.
///
/// # Returns
///
/// 成功した場合は [`Ok(())`], 失敗した場合はエラー文字列を含む [`Err`].
// 実際のユーザーの設定ディレクトリへ書くため, カバレッジの対象外にする (ロジックは save_config_to で検証する).
#[cfg(not(tarpaulin_include))]
#[tauri::command(async)]
#[specta::specta]
pub fn save_config(config: AppConfig) -> Result<(), String> {
    save_config_to(dirs::config_dir().as_deref(), &config).inspect_err(|e| {
        log::error!(
            "Failed to write the app settings: {} ({:?})",
            e,
            dirs::config_dir()
        );
    })?;
    log::info!("Wrote the app settings");
    Ok(())
}

#[cfg(test)]
#[path = "../../tests/unit/commands/test_config.rs"]
mod tests;
