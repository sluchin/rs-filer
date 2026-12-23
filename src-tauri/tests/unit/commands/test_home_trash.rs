//! `home_trash` の単体テスト.

use super::*;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::AtomicBool;

/// 別のディスクへの移動と同じように, 名前の変更を失敗させます.
fn cross_device(_: &Path, _: &Path) -> std::io::Result<()> {
    Err(std::io::Error::other("cross-device"))
}

/// `src` をゴミ箱へ移し, 失敗の理由を文字列で返します.
fn run(src: &Path, trash: &HomeTrash, cancelled: bool) -> Result<(), String> {
    let cancel = AtomicBool::new(cancelled);
    let skip = HashSet::new();
    let mut report = |_| {};
    let mut progress = Progress {
        cancel: &cancel,
        skip: &skip,
        on_progress: &mut report,
        done: 0,
        total: 0,
        last_sent: None,
        sizes: HashMap::new(),
    };
    move_into(src, trash, &cross_device, &mut progress).map_err(|stop| match stop {
        Stop::Cancelled => "cancelled".to_string(),
        Stop::Failed(message) => message,
    })
}

#[test]
fn test_move_into_writes_the_trash_info_and_numbers_the_same_names() {
    let dir = tempfile::tempdir().unwrap();
    let trash = HomeTrash {
        dir: dir.path().join("Trash"),
        freedesktop: true,
    };
    let src = dir.path().join("a b.txt");
    for text in ["one", "two"] {
        fs::write(&src, text).unwrap();
        run(&src, &trash, false).unwrap();
        assert!(!src.exists());
    }
    let read = |path: &str| fs::read_to_string(trash.dir.join(path)).unwrap();
    assert_eq!(read("files/a b.txt"), "one");
    assert_eq!(read("files/a b.txt.2"), "two");
    let info = read("info/a b.txt.2.trashinfo");
    assert!(info.starts_with("[Trash Info]\nPath="));
    assert!(info.contains("/a%20b.txt\nDeletionDate="));
}

#[test]
fn test_move_into_moves_a_directory_without_info() {
    let dir = tempfile::tempdir().unwrap();
    let trash = HomeTrash {
        dir: dir.path().join("trash"),
        freedesktop: false,
    };
    let src = dir.path().join("d");
    fs::create_dir(&src).unwrap();
    fs::write(src.join("f"), "x").unwrap();
    run(&src, &trash, false).unwrap();
    assert!(!src.exists());
    assert_eq!(fs::read_to_string(trash.dir.join("d/f")).unwrap(), "x");
}

#[test]
fn test_move_into_keeps_the_source_when_it_fails() {
    let dir = tempfile::tempdir().unwrap();
    let trash = HomeTrash {
        dir: dir.path().join("d/Trash"),
        freedesktop: true,
    };
    let src = dir.path().join("d");
    fs::create_dir(&src).unwrap();
    // ゴミ箱を含むディレクトリ
    assert!(run(&src, &trash, false)
        .unwrap_err()
        .contains("contains the home trash"));
    // 中断は, 記録を残さない
    let file = dir.path().join("f");
    fs::write(&file, "x").unwrap();
    assert_eq!(run(&file, &trash, true).unwrap_err(), "cancelled");
    assert!(file.exists());
    assert!(!trash.dir.join("info/f.trashinfo").exists());
    // 無い対象と, ゴミ箱を作れない場合
    assert!(run(&dir.path().join("no"), &trash, false).is_err());
    let blocked = HomeTrash {
        dir: file.join("Trash"),
        freedesktop: false,
    };
    assert!(run(&file, &blocked, false)
        .unwrap_err()
        .starts_with("home trash: "));
}

#[test]
fn test_reserve_skips_the_used_info_and_reports_the_errors() {
    let dir = tempfile::tempdir().unwrap();
    let trash = HomeTrash {
        dir: dir.path().join("Trash"),
        freedesktop: true,
    };
    fs::create_dir_all(trash.dir.join("info")).unwrap();
    // 記録だけが残っている名前は, 使わない
    fs::write(trash.dir.join("info/f.trashinfo"), "").unwrap();
    let (dst, _) = reserve(&trash, &dir.path().join("f")).unwrap();
    assert_eq!(dst, trash.dir.join("files/f.2"));
    // 記録の名前が長すぎて, 作れない
    let long = dir.path().join("x".repeat(250));
    assert!(reserve(&trash, &long).is_err());
    // 番号を使い切った
    for number in 3..=MAX_NUMBER {
        fs::write(trash.dir.join(format!("files/f.{number}")), "").unwrap();
    }
    fs::write(trash.dir.join("files/f"), "").unwrap();
    let error = reserve(&trash, &dir.path().join("f")).unwrap_err();
    assert!(error.to_string().contains("too many"));
}

#[test]
fn test_of_this_os_is_under_a_known_directory() {
    assert!(HomeTrash::of_this_os().is_some_and(|trash| trash.dir.is_absolute()));
}
