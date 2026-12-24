//! Linux のクリップボードのファイルリスト.
//!
//! GNOME のデスクトップアイコンは `x-special/gnome-copied-files` 形式だけを受け付けるので,
//! `text/uri-list` と一緒に, この形式でも入れて, 読みます. この形式は, コピーか切り取りかも伝えます.

use gtk::glib;

/// GNOME のファイルのコピー・切り取りの形式の名前.
const GNOME_FILES: &str = "x-special/gnome-copied-files";

/// GNOME の形式の内容 (1 行目が `copy` か `cut`, 続く行が URI) を作ります.
///
/// # Arguments
///
/// * `paths` - ファイルの絶対パス.
/// * `cut` - 切り取りの場合は `true`.
///
/// # Returns
///
/// 内容と, URI のリスト. 絶対パスでないものがある場合はエラー文字列を含む [`Err`].
fn gnome_content(paths: &[String], cut: bool) -> Result<(String, Vec<String>), String> {
    let uris = paths
        .iter()
        .map(|path| {
            glib::filename_to_uri(path, None)
                .map(|uri| uri.to_string())
                .map_err(|e| format!("Failed to copy: {e}"))
        })
        .collect::<Result<Vec<_>, _>>()?;
    let action = if cut { "cut" } else { "copy" };
    Ok((format!("{action}\n{}", uris.join("\n")), uris))
}

/// GNOME の形式の内容を読みます.
///
/// # Arguments
///
/// * `content` - クリップボードの内容.
///
/// # Returns
///
/// ローカルのファイルのパスと, 切り取りかどうか. 形式が違うか, ローカルのファイルが無ければ [`None`].
fn parse_gnome_content(content: &str) -> Option<(Vec<String>, bool)> {
    let mut lines = content.lines();
    let cut = match lines.next()? {
        "copy" => false,
        "cut" => true,
        _ => return None,
    };
    let paths: Vec<String> = lines
        .filter_map(|uri| glib::filename_from_uri(uri.trim_end_matches('\0')).ok())
        .map(|(path, _)| path.to_string_lossy().into_owned())
        .collect();
    (!paths.is_empty()).then_some((paths, cut))
}

// ここから下は, GTK の実際のクリップボードを使うだけで, cargo test では使えないため,
// カバレッジの対象外にする (内容の組み立てと読み取りは, 上の 2 つの関数で検証する).

/// ファイルをクリップボードへ入れます. GTK を使うので, メインスレッドで呼びます.
///
/// # Arguments
///
/// * `paths` - ファイルの絶対パス.
/// * `cut` - 切り取りの場合は `true`.
///
/// # Returns
///
/// 成功した場合は [`Ok`]. 失敗した場合はエラー文字列を含む [`Err`].
#[cfg(not(tarpaulin_include))]
pub(super) fn set_files(paths: &[String], cut: bool) -> Result<(), String> {
    use gtk::{TargetEntry, TargetFlags};

    let (content, uris) = gnome_content(paths, cut)?;
    let text = paths.join("\n");
    let targets: Vec<TargetEntry> = [
        (GNOME_FILES, 0),
        ("text/uri-list", 1),
        ("UTF8_STRING", 2),
        ("text/plain;charset=utf-8", 2),
    ]
    .iter()
    .map(|(name, info)| TargetEntry::new(name, TargetFlags::empty(), *info))
    .collect();
    let clipboard = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
    let set = clipboard.set_with_data(&targets, move |_, selection, info| match info {
        0 => selection.set(&selection.target(), 8, content.as_bytes()),
        1 => {
            let uris: Vec<&str> = uris.iter().map(String::as_str).collect();
            selection.set_uris(&uris);
        }
        _ => {
            selection.set_text(&text);
        }
    });
    if !set {
        return Err("Failed to copy to the clipboard".to_string());
    }
    Ok(())
}

/// クリップボードのファイルを読みます. GTK を使うので, メインスレッドで呼びます.
///
/// # Returns
///
/// ファイルのパスと, 切り取りかどうか (`text/uri-list` だけの場合は分からないので [`None`]).
/// ファイルが無い場合は空.
#[cfg(not(tarpaulin_include))]
pub(super) fn get_files() -> (Vec<String>, Option<bool>) {
    let clipboard = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
    let gnome = clipboard
        .wait_for_contents(&gtk::gdk::Atom::intern(GNOME_FILES))
        .and_then(|data| parse_gnome_content(&String::from_utf8_lossy(&data.data())));
    if let Some((paths, cut)) = gnome {
        return (paths, Some(cut));
    }
    let paths = clipboard
        .wait_for_uris()
        .iter()
        .filter_map(|uri| glib::filename_from_uri(uri).ok())
        .map(|(path, _)| path.to_string_lossy().into_owned())
        .collect();
    (paths, None)
}

#[cfg(test)]
#[path = "../../tests/unit/commands/test_clipboard_linux.rs"]
mod tests;
