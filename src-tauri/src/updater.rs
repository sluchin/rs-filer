//! ダウンロードした更新を, アプリが終わるときまで持つモジュール.
//!
//! 入れ替えをアプリの終了まで待つのは, 作業中の画面を閉じないためです
//! (Windows では, 入れ替えがアプリを終わらせる).

use std::sync::{Mutex, MutexGuard, PoisonError};

/// 更新を入れ替える処理. 失敗したら, その理由を返す.
pub type Install = Box<dyn FnOnce() -> Result<(), String> + Send>;

/// ダウンロードを終えて, 入れ替えを待っている更新 (版と, 入れ替える処理).
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<(String, Install)>>);

impl PendingUpdate {
    fn lock(&self) -> MutexGuard<'_, Option<(String, Install)>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// 同じ版を, すでにダウンロードしたかを返します (別のウィンドウで押したとき).
    ///
    /// # Arguments
    ///
    /// * `version` - 調べる版.
    ///
    /// # Returns
    ///
    /// ダウンロードしてあれば `true`.
    pub fn has(&self, version: &str) -> bool {
        self.lock().as_ref().is_some_and(|(v, _)| v == version)
    }

    /// ダウンロードした更新を覚えます. 前の更新は捨てます.
    ///
    /// # Arguments
    ///
    /// * `version` - 更新の版.
    /// * `install` - 入れ替える処理.
    pub fn set(&self, version: String, install: Install) {
        *self.lock() = Some((version, install));
    }

    /// 覚えた更新があれば, 入れ替えます. 失敗しても, ログに残すだけで, 終了は止めません.
    pub fn install(&self) {
        let Some((version, install)) = self.lock().take() else {
            return;
        };
        log::info!("Installing the update: version={version}");
        match install() {
            Ok(()) => log::info!("Installed the update: version={version}"),
            Err(e) => log::error!("Failed to install the update {version}: {e}"),
        }
    }
}

#[cfg(test)]
#[path = "../tests/unit/test_updater.rs"]
mod tests;
