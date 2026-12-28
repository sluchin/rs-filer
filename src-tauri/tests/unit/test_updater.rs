//! `updater` の単体テスト.

use super::*;
use std::sync::{
    atomic::{AtomicU32, Ordering},
    Arc,
};

/// 呼ばれた回数を数えて, `result` を返す入れ替えの処理を作ります.
fn install(count: &Arc<AtomicU32>, result: Result<(), String>) -> Install {
    let count = count.clone();
    Box::new(move || {
        count.fetch_add(1, Ordering::Relaxed);
        result
    })
}

#[test]
fn test_install_runs_the_pending_update_once() {
    let count = Arc::new(AtomicU32::new(0));
    let pending = PendingUpdate::default();
    pending.install();
    assert!(!pending.has("0.11.0"));

    pending.set("0.11.0".into(), install(&count, Ok(())));
    assert!(pending.has("0.11.0"));
    assert!(!pending.has("0.12.0"));
    assert_eq!(count.load(Ordering::Relaxed), 0);

    pending.install();
    pending.install();
    assert_eq!(count.load(Ordering::Relaxed), 1);
    assert!(!pending.has("0.11.0"));
}

#[test]
fn test_set_replaces_the_older_update() {
    let (old, new) = (Arc::new(AtomicU32::new(0)), Arc::new(AtomicU32::new(0)));
    let pending = PendingUpdate::default();
    pending.set("0.11.0".into(), install(&old, Ok(())));
    pending.set("0.12.0".into(), install(&new, Ok(())));
    pending.install();
    assert_eq!(old.load(Ordering::Relaxed), 0);
    assert_eq!(new.load(Ordering::Relaxed), 1);
}

#[test]
fn test_install_does_not_panic_on_a_failure() {
    let count = Arc::new(AtomicU32::new(0));
    let pending = PendingUpdate::default();
    pending.set("0.11.0".into(), install(&count, Err("denied".into())));
    pending.install();
    assert_eq!(count.load(Ordering::Relaxed), 1);
}

/// 公開鍵が無いか, 版を署名に含めない設定だと, 更新を安全に受け取れません.
#[test]
fn test_config_has_the_updater_key() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let text = std::fs::read_to_string(root.join("tauri.conf.json")).unwrap();
    let config: serde_json::Value = serde_json::from_str(&text).unwrap();
    let updater = &config["plugins"]["updater"];
    assert!(!updater["pubkey"].as_str().unwrap().is_empty());
    assert_eq!(updater["requireSignedVersion"], true);
}
