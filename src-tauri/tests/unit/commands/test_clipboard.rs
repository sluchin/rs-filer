//! `commands::clipboard` の単体テスト.
//!
//! 非公開の関数も検証するため, 結合テストではなく, `commands::clipboard` の子モジュール (`#[path]`) として組み込む.

use super::*;
use std::cell::RefCell;
use tempfile::tempdir;

/// テスト用のクリップボード. `fail` が `true` の場合は, 読み書きに失敗する.
#[derive(Default)]
struct FakeClipboard {
    text: RefCell<String>,
    files: RefCell<Vec<String>>,
    /// 読み取りで返す, 切り取りかどうか (形式が伝えない OS は `None`).
    known: Option<bool>,
    fail: bool,
}

impl FakeClipboard {
    fn with_text(text: &str) -> Self {
        Self {
            text: RefCell::new(text.to_string()),
            ..Self::default()
        }
    }

    fn with_files(files: &[String]) -> Self {
        Self {
            files: RefCell::new(files.to_vec()),
            ..Self::default()
        }
    }

    fn failing() -> Self {
        Self {
            fail: true,
            ..Self::default()
        }
    }

    fn check(&self) -> Result<(), String> {
        if self.fail {
            Err("clipboard error".to_string())
        } else {
            Ok(())
        }
    }
}

impl SystemClipboard for FakeClipboard {
    fn set_text(&self, text: String) -> Result<(), String> {
        self.check()?;
        *self.text.borrow_mut() = text;
        Ok(())
    }

    fn get_text(&self) -> Result<String, String> {
        self.check()?;
        Ok(self.text.borrow().clone())
    }

    fn set_file_list(&self, paths: &[String], _cut: bool) -> Result<(), String> {
        self.check()?;
        *self.files.borrow_mut() = paths.to_vec();
        Ok(())
    }

    fn get_file_list(&self) -> Result<FileList, String> {
        self.check()?;
        Ok((self.files.borrow().clone(), self.known))
    }
}

fn path_string(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

#[test]
fn test_copy_files_with_existing_only_success() {
    let dir = tempdir().unwrap();
    // `;` や空白を含む名前も, 分割されずに, そのまま入る.
    let a = dir.path().join("a;b.txt");
    let b = dir.path().join("with space.txt");
    fs::write(&a, "1").unwrap();
    fs::write(&b, "2").unwrap();
    let missing = dir.path().join("missing.txt");
    let clipboard = FakeClipboard::default();

    copy_files_with(
        &clipboard,
        vec![path_string(&a), path_string(&missing), path_string(&b)],
        false,
    )
    .unwrap();

    assert_eq!(
        *clipboard.files.borrow(),
        vec![path_string(&a), path_string(&b)]
    );
    assert_eq!(
        read_files_with(&clipboard).unwrap().0,
        vec![path_string(&a), path_string(&b)]
    );
}

#[cfg(unix)]
#[test]
fn test_copy_files_with_dangling_symlink_success() {
    // リンク先の無いシンボリックリンクも, コピー・貼り付けの対象にする.
    let dir = tempdir().unwrap();
    let link = dir.path().join("broken");
    std::os::unix::fs::symlink(dir.path().join("missing"), &link).unwrap();
    let clipboard = FakeClipboard::default();

    copy_files_with(&clipboard, vec![path_string(&link)], false).unwrap();

    assert_eq!(
        read_files_with(&clipboard).unwrap().0,
        vec![path_string(&link)]
    );
}

#[test]
fn test_cut_files_success() {
    let dir = tempdir().unwrap();
    let a = path_string(&dir.path().join("a.txt"));
    let b = path_string(&dir.path().join("b.txt"));
    fs::write(&a, "1").unwrap();
    fs::write(&b, "2").unwrap();
    let clipboard = FakeClipboard::default();
    let store = Mutex::new(Vec::new());
    let files = |paths: &[&String], cut| ClipboardFiles {
        paths: paths.iter().map(|p| p.to_string()).collect(),
        cut,
    };

    set_files_with(&clipboard, &store, vec![a.clone(), b.clone()], true).unwrap();
    assert_eq!(
        get_files_with(&clipboard, &store).unwrap(),
        files(&[&a, &b], true)
    );

    // 他のアプリがクリップボードを書き換えたら, 切り取りではない
    clipboard
        .set_file_list(std::slice::from_ref(&a), false)
        .unwrap();
    assert_eq!(
        get_files_with(&clipboard, &store).unwrap(),
        files(&[&a], false)
    );

    // コピーし直したら, 切り取りを忘れる
    set_files_with(&clipboard, &store, vec![a.clone()], false).unwrap();
    assert_eq!(
        get_files_with(&clipboard, &store).unwrap(),
        files(&[&a], false)
    );
    assert!(set_files_with(&clipboard, &store, vec![], true).is_err());
    assert!(get_files_with(&FakeClipboard::failing(), &store).is_err());
}

#[cfg(unix)]
#[test]
fn test_cut_symlink_returns_the_link_success() {
    let dir = tempdir().unwrap();
    let target = dir.path().join("target");
    let link = dir.path().join("link");
    fs::write(&target, "1").unwrap();
    std::os::unix::fs::symlink(&target, &link).unwrap();
    let clipboard = FakeClipboard::default();
    let store = Mutex::new(Vec::new());

    set_files_with(&clipboard, &store, vec![path_string(&link)], true).unwrap();
    // 実際のクリップボードは, リンク先のパスを返す
    let real = path_string(&fs::canonicalize(&target).unwrap());
    clipboard.set_file_list(&[real], false).unwrap();

    assert_eq!(
        get_files_with(&clipboard, &store).unwrap(),
        ClipboardFiles {
            paths: vec![path_string(&link)],
            cut: true
        }
    );
}

#[test]
fn test_copy_files_with_failure() {
    let dir = tempdir().unwrap();
    let a = dir.path().join("a.txt");
    fs::write(&a, "1").unwrap();
    let clipboard = FakeClipboard::default();

    assert_eq!(
        copy_files_with(&clipboard, vec![], false).unwrap_err(),
        "No files to copy"
    );
    assert_eq!(
        copy_files_with(
            &clipboard,
            vec![path_string(&dir.path().join("none"))],
            false
        )
        .unwrap_err(),
        "No existing files to copy"
    );
    assert_eq!(
        copy_files_with(&FakeClipboard::failing(), vec![path_string(&a)], false).unwrap_err(),
        "clipboard error"
    );
}

// Windows では, 名前に改行を使えないため, Unix だけで検証する.
#[cfg(unix)]
#[test]
fn test_paths_from_text_success() {
    let dir = tempdir().unwrap();
    // 改行を含む名前でも, 全体が存在するパスなら, 1 つのパスとして扱う.
    let multi = dir.path().join("a\nb.txt");
    fs::write(&multi, "1").unwrap();
    assert_eq!(
        paths_from_text(&format!("{}\n", path_string(&multi))),
        vec![path_string(&multi)]
    );
    // そうでなければ, 1 行を 1 つのパスとして扱う.
    assert_eq!(paths_from_text("/x/a\r\n/x/b\n"), vec!["/x/a", "/x/b"]);
    assert!(paths_from_text("\n").is_empty());
}

#[test]
fn test_read_files_with_text_fallback_success() {
    let dir = tempdir().unwrap();
    let a = dir.path().join("a.txt");
    fs::write(&a, "1").unwrap();
    let missing = dir.path().join("missing.txt");
    // ファイルリストが無ければ, 文字のパスを読み, 存在するものだけを返す.
    let clipboard =
        FakeClipboard::with_text(&format!("{}\n{}", path_string(&a), path_string(&missing)));

    assert_eq!(
        read_files_with(&clipboard).unwrap().0,
        vec![path_string(&a)]
    );
}

#[test]
fn test_read_files_with_failure() {
    let dir = tempdir().unwrap();
    assert_eq!(
        read_files_with(&FakeClipboard::default()).unwrap_err(),
        "Clipboard is empty"
    );
    assert_eq!(
        read_files_with(&FakeClipboard::with_files(&[path_string(
            &dir.path().join("none")
        )]))
        .unwrap_err(),
        "No valid file paths in clipboard"
    );
    assert_eq!(
        read_files_with(&FakeClipboard::failing()).unwrap_err(),
        "clipboard error"
    );
}

#[test]
fn test_copy_text_with_success_and_failure() {
    let clipboard = FakeClipboard::default();
    copy_text_with(&clipboard, "名前.txt".to_string()).unwrap();
    assert_eq!(*clipboard.text.borrow(), "名前.txt");

    assert_eq!(
        copy_text_with(&clipboard, String::new()).unwrap_err(),
        "No text to copy"
    );
    assert_eq!(
        copy_text_with(&FakeClipboard::failing(), "x".to_string()).unwrap_err(),
        "clipboard error"
    );
}

#[test]
fn test_get_files_follows_the_clipboard_action_success() {
    let dir = tempdir().unwrap();
    let a = dir.path().join("a.txt");
    fs::write(&a, "1").unwrap();
    let a = path_string(&a);
    let store = Mutex::new(Vec::new());

    // ほかのアプリが切り取ったものは, このアプリで覚えていなくても, 切り取り.
    for cut in [true, false] {
        let clipboard = FakeClipboard {
            known: Some(cut),
            ..FakeClipboard::with_files(std::slice::from_ref(&a))
        };
        assert_eq!(
            get_files_with(&clipboard, &store).unwrap(),
            ClipboardFiles {
                paths: vec![a.clone()],
                cut
            }
        );
    }
}
