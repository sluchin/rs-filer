//! ゴミ箱を使えない場所 (NAS などのネットワーク上) のファイルを, ホームディレクトリのゴミ箱へ移すモジュール.
//!
//! Linux は freedesktop.org の仕様のホームのゴミ箱 (`~/.local/share/Trash`) に, 元の場所の記録
//! (`.trashinfo`) と共に移すので, ファイルマネージャーから元の場所へ戻せます. macOS は `~/.Trash`,
//! Windows は `~/.rsfiler-trash` へ移すだけで, 元の場所は記録しません.

use super::transfer::{move_one, Progress, Stop};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// 同じ名前があるときに試す, 番号の上限.
const MAX_NUMBER: u32 = 1_000;

/// ホームのゴミ箱の場所.
pub struct HomeTrash {
    /// ゴミ箱のディレクトリ.
    pub dir: PathBuf,
    /// true の場合, freedesktop.org の仕様の配置 (`files` と `info`) にする.
    pub freedesktop: bool,
}

impl HomeTrash {
    /// この OS のホームのゴミ箱を返します.
    ///
    /// # Returns
    ///
    /// ゴミ箱の場所. ホームディレクトリが分からなければ [`None`].
    #[cfg(target_os = "windows")]
    pub fn of_this_os() -> Option<Self> {
        Some(Self {
            dir: dirs::home_dir()?.join(".rsfiler-trash"),
            freedesktop: false,
        })
    }

    /// この OS のホームのゴミ箱を返します.
    ///
    /// # Returns
    ///
    /// ゴミ箱の場所. ホームディレクトリが分からなければ [`None`].
    #[cfg(target_os = "macos")]
    pub fn of_this_os() -> Option<Self> {
        Some(Self {
            dir: dirs::home_dir()?.join(".Trash"),
            freedesktop: false,
        })
    }

    /// この OS のホームのゴミ箱を返します.
    ///
    /// # Returns
    ///
    /// ゴミ箱の場所. ホームディレクトリが分からなければ [`None`].
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    pub fn of_this_os() -> Option<Self> {
        Some(Self {
            dir: dirs::data_dir()?.join("Trash"),
            freedesktop: true,
        })
    }
}

/// ホームのゴミ箱の場所を返すコマンド (確認の画面に表示する).
///
/// # Returns
///
/// ゴミ箱のディレクトリのパス. 分からなければ [`Err`].
#[cfg(not(tarpaulin_include))]
#[tauri::command]
#[specta::specta]
pub fn home_trash_path() -> Result<String, String> {
    HomeTrash::of_this_os()
        .map(|trash| trash.dir.to_string_lossy().into_owned())
        .ok_or_else(|| "Home directory is not found".to_string())
}

/// `.trashinfo` の `Path` に書くために, パスをパーセント符号化します.
///
/// # Arguments
///
/// * `path` - 絶対パス.
///
/// # Returns
///
/// 英数字と `-_.~/` 以外のバイトを `%XX` にした文字列.
fn encode(path: &Path) -> String {
    path.as_os_str()
        .as_encoded_bytes()
        .iter()
        .map(|&b| match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// ゴミ箱の中の, 使われていない名前を確保します.
///
/// freedesktop の配置では, `.trashinfo` を新しく作ることで名前を確保します.
///
/// # Arguments
///
/// * `trash` - ゴミ箱.
/// * `src` - 移す対象の絶対パス.
///
/// # Returns
///
/// 移動先のパスと, 作った `.trashinfo` のパス (freedesktop の配置のときだけ).
fn reserve(trash: &HomeTrash, src: &Path) -> std::io::Result<(PathBuf, Option<PathBuf>)> {
    let name = src
        .file_name()
        .ok_or_else(|| std::io::Error::other("no file name"))?
        .to_string_lossy()
        .into_owned();
    let files = if trash.freedesktop {
        fs::create_dir_all(trash.dir.join("info"))?;
        trash.dir.join("files")
    } else {
        trash.dir.clone()
    };
    fs::create_dir_all(&files)?;
    for number in 1..=MAX_NUMBER {
        let candidate = match number {
            1 => name.clone(),
            _ => format!("{name}.{number}"),
        };
        let dst = files.join(&candidate);
        if fs::symlink_metadata(&dst).is_ok() {
            continue;
        }
        if !trash.freedesktop {
            return Ok((dst, None));
        }
        let info = trash
            .dir
            .join("info")
            .join(format!("{candidate}.trashinfo"));
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&info)
        {
            Ok(mut file) => {
                let date = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S");
                writeln!(
                    file,
                    "[Trash Info]\nPath={}\nDeletionDate={date}",
                    encode(src)
                )?;
                return Ok((dst, Some(info)));
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e),
        }
    }
    Err(std::io::Error::other("too many items of the same name"))
}

/// 1 つの対象を, ホームのゴミ箱へ移します. 別のディスクからは, コピーしてから元を消します.
///
/// # Arguments
///
/// * `src` - 対象の絶対パス.
/// * `trash` - ゴミ箱.
/// * `renamer` - 名前の変更を行う関数.
/// * `progress` - 進捗の窓口.
///
/// # Returns
///
/// 成功した場合は [`Ok`]. 中断・失敗した場合は [`Stop`]. コピーの途中で止めた場合, 元は残ります.
pub(super) fn move_into(
    src: &Path,
    trash: &HomeTrash,
    renamer: &dyn Fn(&Path, &Path) -> std::io::Result<()>,
    progress: &mut Progress,
) -> Result<(), Stop> {
    let failed = |e: std::io::Error| Stop::Failed(format!("home trash: {}: {e}", src.display()));
    let metadata = fs::symlink_metadata(src).map_err(failed)?;
    // ゴミ箱を含むディレクトリは, 自分の中へコピーし続けることになるので, 断る.
    if metadata.is_dir() {
        fs::create_dir_all(&trash.dir).map_err(failed)?;
        let inside = fs::canonicalize(&trash.dir)
            .map_err(failed)?
            .starts_with(fs::canonicalize(src).map_err(failed)?);
        if inside {
            return Err(Stop::Failed(format!(
                "Cannot move a directory that contains the home trash: {}",
                src.display()
            )));
        }
    }
    let (dst, info) = reserve(trash, src).map_err(failed)?;
    let result = move_one(src, &dst, false, renamer, progress);
    // 移せなかったときは, 記録を残さない (移動先ができていれば, 中身があるので残す).
    if result.is_err() && fs::symlink_metadata(&dst).is_err() {
        if let Some(info) = info {
            let _ = fs::remove_file(info);
        }
    }
    result
}

#[cfg(test)]
#[path = "../../tests/unit/commands/test_home_trash.rs"]
mod tests;
