import { useCallback, useEffect } from "react";
import log from "loglevel";
import { getAppInfo, onAboutRequested, type AppInfo } from "../services/about";

/**
 * アプリの名前とバージョンを読んで渡す関数を返します. メニューバー (macOS) の「〜について」が選ばれたときも, この関数を呼びます.
 *
 * @param onOpen - 名前とバージョンを受け取って, ダイアログを開く関数 (useDialogs の, 安定した関数).
 * @returns 名前とバージョンを読んで, `onOpen` に渡す関数 (「≡」のメニューから呼ぶ).
 */
export function useAboutMenu(onOpen: (info: AppInfo) => void): () => void {
  const showAbout = useCallback((): void => {
    getAppInfo()
      .then(onOpen)
      .catch((e) => log.error("get app info failed", e));
    // onOpen は, useDialogs の安定した関数を渡す前提 (変わっても, 作り直さない).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const unlisten = onAboutRequested(showAbout);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, [showAbout]);

  return showAbout;
}
