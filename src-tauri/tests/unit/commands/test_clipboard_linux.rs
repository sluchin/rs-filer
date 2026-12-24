//! `commands::clipboard::linux` の単体テスト.

use super::*;

fn paths(list: &[&str]) -> Vec<String> {
    list.iter().map(|p| p.to_string()).collect()
}

#[test]
fn test_gnome_content_round_trip_success() {
    let files = paths(&["/tmp/a b.txt", "/tmp/日本語;#.txt"]);

    for (cut, action) in [(false, "copy"), (true, "cut")] {
        let (content, uris) = gnome_content(&files, cut).unwrap();
        assert!(content.starts_with(&format!("{action}\nfile:///tmp/a%20b.txt\n")));
        assert_eq!(uris.len(), 2);
        assert_eq!(parse_gnome_content(&content), Some((files.clone(), cut)));
    }
}

#[test]
fn test_gnome_content_relative_path_error() {
    let error = gnome_content(&paths(&["relative"]), false).unwrap_err();
    assert!(error.starts_with("Failed to copy"));
}

#[test]
fn test_parse_gnome_content_other_formats_none() {
    assert_eq!(parse_gnome_content(""), None);
    assert_eq!(parse_gnome_content("move\nfile:///a"), None);
    // ローカルのファイルでない URI は, 使わない.
    assert_eq!(parse_gnome_content("copy\nsmb://host/a"), None);
    assert_eq!(
        parse_gnome_content("cut\nsmb://host/a\nfile:///a\0"),
        Some((paths(&["/a"]), true))
    );
}
