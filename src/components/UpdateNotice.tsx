import { useEffect, useRef, useState, type ReactElement } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import log from "loglevel";
import { t } from "../i18n";
import {
  CHECK_INTERVAL_MS,
  dismissUpdate,
  findUpdate,
  type Update,
} from "../services/updateCheck";
import { canInstallUpdate, downloadUpdate } from "../services/tauriApi";

/** ダウンロードの状態. */
type Phase = "idle" | "downloading" | "ready" | "failed";

/** {@link UpdateNotice} の引数. */
export interface UpdateNoticeProps {
  /** 新しいリリースを調べるか (設定の `check_for_updates`). */
  enabled: boolean;
  /** 「≡」のメニューの「更新を確認」を選ぶたびに増える番号 (今すぐ調べる頼み). 増えなければ, 何もしない. */
  checkRequest?: number;
}

/**
 * 新しいリリースがあるときに, 知らせを表示するコンポーネント.
 *
 * @param props - {@link UpdateNoticeProps}.
 * @returns 知らせ. 新しいリリースが無ければ `null`.
 */
export default function UpdateNotice({
  enabled,
  checkRequest = 0,
}: UpdateNoticeProps): ReactElement | null {
  const [update, setUpdate] = useState<Update | null>(null);
  const [installable, setInstallable] = useState(false);
  // ダウンロードを始めた版と, その状態. もっと新しい版が出たら, 始めからになる.
  const [progress, setProgress] = useState<{ tag: string; phase: Phase }>();
  // 閉じた知らせの版. 調べ直しても, また出さない.
  const [closed, setClosed] = useState<string | null>(null);
  // 「更新を確認」で調べて, 新しいリリースが無かったか (一時的に知らせる)
  const [upToDate, setUpToDate] = useState(false);
  const requested = useRef(checkRequest);

  useEffect(() => {
    if (!enabled) return;
    const check = (): void => {
      getVersion()
        .then((version) => findUpdate(version))
        .then(setUpdate)
        // 通信できないときは, 知らせない (出している知らせは残す)
        .catch((e) => log.debug("update check failed", e));
    };
    check();
    // 起動したままでも, 後から公開された版を知らせる
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [enabled]);

  useEffect(() => {
    canInstallUpdate()
      .then(setInstallable)
      .catch((e) => log.debug("bundle type failed", e));
  }, []);

  // 止めていても, 間隔も, 閉じた版かどうかも無視して, 今すぐ調べ直す
  useEffect(() => {
    if (checkRequest === requested.current) return;
    requested.current = checkRequest;
    setUpToDate(false);
    getVersion()
      .then((version) => findUpdate(version, true))
      .then((found) => {
        setUpdate(found);
        if (found) setClosed(null);
        setUpToDate(found === null);
      })
      .catch((e) => log.debug("update check failed", e));
  }, [checkRequest]);

  if (update === null || update.tag === closed) {
    // 「更新を確認」で調べて, 新しいリリースが無かったときだけ, 一時的に知らせる
    if (!upToDate) return null;
    return (
      <div role="status" className="update-notice">
        <span>{t("No updates found")}</span>
        <button type="button" onClick={() => setUpToDate(false)}>
          {t("Close")}
        </button>
      </div>
    );
  }
  const { tag } = update;
  const phase = progress?.tag === tag ? progress.phase : "idle";

  const download = (): void => {
    setProgress({ tag, phase: "downloading" });
    downloadUpdate()
      .then(() => setProgress({ tag, phase: "ready" }))
      .catch((e) => {
        log.error("update download failed", e);
        setProgress({ tag, phase: "failed" });
      });
  };

  return (
    <div role="status" className="update-notice">
      <span>
        {phase === "ready"
          ? t("Version {version} will be installed when you quit", {
              version: tag,
            })
          : phase === "failed"
            ? t("Could not download version {version}", { version: tag })
            : t("Version {version} is available", { version: tag })}
      </span>
      {installable && phase !== "ready" && (
        <button
          type="button"
          disabled={phase === "downloading"}
          onClick={download}
        >
          {phase === "downloading" ? t("Downloading...") : t("Update")}
        </button>
      )}
      <button
        type="button"
        onClick={() =>
          void openUrl(update.url).catch((e) => log.error("open_url failed", e))
        }
      >
        {t("Open the release page")}
      </button>
      <button
        type="button"
        onClick={() => {
          // ダウンロードを始めた後は, 知らせだけを消す (入れ替えに失敗したら, 次の起動でまた知らせる)
          if (phase === "idle" || phase === "failed") dismissUpdate(tag);
          setClosed(tag);
        }}
      >
        {t("Close")}
      </button>
    </div>
  );
}
