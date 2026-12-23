//! `locale` の単体テスト.

use super::*;

/// 環境変数の代わりに、組を返す関数を作ります.
fn env(pairs: &'static [(&'static str, &'static str)]) -> impl Fn(&str) -> Option<String> {
    move |name| {
        pairs
            .iter()
            .find(|(key, _)| *key == name)
            .map(|(_, value)| (*value).to_string())
    }
}

/// `LC_ALL`、`LC_MESSAGES`、`LANG` の順に、空でない最初の値を使います.
#[test]
fn test_locale_language_follows_the_posix_order() {
    assert_eq!(locale_language(env(&[("LANG", "ja_JP.UTF-8")])), "ja");
    assert_eq!(
        locale_language(env(&[("LANG", "ja_JP.UTF-8"), ("LC_ALL", "en_US.UTF-8")])),
        "en"
    );
    assert_eq!(
        locale_language(env(&[("LANG", "en_US"), ("LC_MESSAGES", "ja_JP")])),
        "ja"
    );
    // 空の値は、飛ばす
    assert_eq!(
        locale_language(env(&[("LC_ALL", ""), ("LANG", "ja_JP.UTF-8")])),
        "ja"
    );
}

/// 無いときと、`C`、`POSIX` は、英語です. `@` 以降と大文字は、取り除きます.
#[test]
fn test_locale_language_defaults_to_english() {
    assert_eq!(locale_language(env(&[])), "en");
    assert_eq!(locale_language(env(&[("LANG", "C")])), "en");
    assert_eq!(locale_language(env(&[("LANG", "POSIX")])), "en");
    assert_eq!(locale_language(env(&[("LANG", "de@euro")])), "de");
    assert_eq!(locale_language(env(&[("LANG", "JA_JP")])), "ja");
}

/// 環境変数が無ければ、OS の表示言語を使います. 環境変数があれば、そちらが先です.
#[test]
fn test_language_with_os_falls_back_to_the_os_language() {
    let os = || Some("ja-JP".to_string());
    assert_eq!(language_with_os(env(&[]), os()), "ja");
    assert_eq!(language_with_os(env(&[("LANG", "")]), os()), "ja");
    assert_eq!(
        language_with_os(env(&[("LANG", "en_US.UTF-8")]), os()),
        "en"
    );
    assert_eq!(language_with_os(env(&[("LC_ALL", "C")]), os()), "en");
    assert_eq!(language_with_os(env(&[]), None), "en");
}

/// 実際の環境でも、空でない言語を返します.
#[test]
fn test_ui_language_is_not_empty() {
    assert!(!ui_language().is_empty());
}
