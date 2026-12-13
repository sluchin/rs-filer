import { useEffect } from "react";
import log from "loglevel";
import { getAppInfo, onAboutRequested, type AppInfo } from "../services/about";

/**
 * メニューの「〜について」が選ばれたら, アプリの名前とバージョンを読んで渡します.
 *
 * @param onOpen - 名前とバージョンを受け取って, ダイアログを開く関数 (描画のたびに変わってもよい).
 */
export function useAboutMenu(onOpen: (info: AppInfo) => void): void {
  useEffect(() => {
    const unlisten = onAboutRequested(() => {
      getAppInfo()
        .then(onOpen)
        .catch((e) => log.error("get app info failed", e));
    });
    return () => {
      unlisten.then((stop) => stop());
    };
    // onOpen は, useDialogs の安定した関数を渡す前提 (変わっても, 受け取りをやり直さない).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
