import { getName, getVersion } from "@tauri-apps/api/app";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** メニューの「〜について」を選んだときに, バックエンドが送るイベント (`menu::ABOUT_EVENT`). */
const EVENT_ABOUT = "menu-about";

/** アプリの名前とバージョン. */
export interface AppInfo {
  /** アプリの名前. */
  name: string;
  /** バージョン. */
  version: string;
}

/**
 * アプリの名前とバージョンを読みます.
 *
 * @returns 名前とバージョン (`tauri.conf.json` の値).
 */
export async function getAppInfo(): Promise<AppInfo> {
  const [name, version] = await Promise.all([getName(), getVersion()]);
  return { name, version };
}

/**
 * メニューバー (macOS) の「〜について」が選ばれたときの通知を受け取ります.
 *
 * @param handler - 選ばれたときに呼ぶ関数.
 * @returns 受け取りをやめる関数.
 */
export function onAboutRequested(handler: () => void): Promise<UnlistenFn> {
  // このウィンドウに向けた通知だけを受け取る (ほかのウィンドウの「〜について」では, 開かない).
  return getCurrentWindow().listen(EVENT_ABOUT, () => handler());
}
