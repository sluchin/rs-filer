//! `menu` の単体テスト.
//!
//! 非公開の関数も検証するため, 結合テストではなく, `menu` の子モジュール (`#[path]`) として組み込む.

use super::*;

/// 項目の文字列は, 日本語なら「<名前> について」, それ以外は "About <名前>" になります.
#[test]
fn test_about_label_names_the_app() {
    assert_eq!(about_label("rsfiler", "ja"), "rsfiler について");
    assert_eq!(about_label("rsfiler", "en"), "About rsfiler");
}

/// フロントエンド (`src/services/about.ts`) が受け取るイベントの名前と, 同じであることを確かめます.
/// 違うと, 「〜について」を選んでも, ダイアログが開きません.
#[test]
fn test_about_event_matches_the_frontend() {
    let api = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/services/about.ts"),
    )
    .unwrap();
    assert!(api.contains(&format!("EVENT_ABOUT = \"{ABOUT_EVENT}\"")));
}

/// 項目の ID は, 空ではなく, イベントの名前とは別です.
#[test]
fn test_about_id_is_distinct() {
    assert!(!ABOUT_ID.is_empty());
    assert_ne!(ABOUT_ID, ABOUT_EVENT);
}
