//! 画面の言語を、環境変数から決めるモジュール.

/// 環境変数 (`LC_ALL`, `LC_MESSAGES`, `LANG` の順) から、画面の言語を決めます.
///
/// 空でない最初の値を使い、`.`, `_`, `@` より前の部分 (`ja_JP.UTF-8` なら `ja`) を、小文字で返します.
/// どれも無いときと、`C`, `POSIX` のときは、英語 (`en`) です.
///
/// # Arguments
///
/// * `get` - 環境変数を読む関数.
///
/// # Returns
///
/// 言語の符号 (`ja`, `en` など).
pub fn locale_language(get: impl Fn(&str) -> Option<String>) -> String {
    let value = ["LC_ALL", "LC_MESSAGES", "LANG"]
        .iter()
        .filter_map(|name| get(name))
        .find(|value| !value.is_empty())
        .unwrap_or_default();
    let language = value
        .split(['.', '_', '@'])
        .next()
        .unwrap_or_default()
        .to_lowercase();
    match language.as_str() {
        "" | "c" | "posix" => "en".to_string(),
        _ => language,
    }
}

/// 実際の環境変数から、画面の言語を決めます.
///
/// # Returns
///
/// 言語の符号 (`ja`, `en` など).
pub fn current_language() -> String {
    locale_language(|name| std::env::var(name).ok())
}

/// 画面の言語を返すコマンド. フロントエンドは、これで、表示する言語を決めます.
///
/// # Returns
///
/// 言語の符号 (`ja`, `en` など).
#[tauri::command]
#[specta::specta]
pub fn ui_language() -> String {
    current_language()
}

#[cfg(test)]
#[path = "../tests/unit/test_locale.rs"]
mod tests;
