import { useEffect, useState, type ReactElement } from "react";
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

/** {@link UpdateNotice} の引数. */
export interface UpdateNoticeProps {
  /** 新しいリリースを調べるか (設定の `check_for_updates`). */
  enabled: boolean;
}

/**
 * 新しいリリースがあるときに, 知らせを表示するコンポーネント.
 *
 * @param props - {@link UpdateNoticeProps}.
 * @returns 知らせ. 新しいリリースが無ければ `null`.
 */
export default function UpdateNotice({
  enabled,
}: UpdateNoticeProps): ReactElement | null {
  const [update, setUpdate] = useState<Update | null>(null);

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

  if (!enabled || update === null) return null;
  return (
    <div role="status" className="update-notice">
      <span>
        {t("Version {version} is available", { version: update.tag })}
      </span>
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
          dismissUpdate(update.tag);
          setUpdate(null);
        }}
      >
        {t("Close")}
      </button>
    </div>
  );
}
