import { useCallback, useEffect, useMemo, useRef } from "react";
import loglevel from "loglevel";
import type { useSettings } from "../../../hooks/useSettings";
import { uniqueNativePaths } from "../../../utils/path";

/** この機能のロガー. */
const log = loglevel.getLogger("bookmarks");

/** 以前の版がブックマークを保存していた localStorage のキー. */
const LEGACY_STORAGE_KEY = "rsfiler.bookmarks";

/**
 * 以前の版が localStorage に保存したブックマークを読み込みます. 読めない場合は空の一覧を返します.
 *
 * @returns ブックマークしたディレクトリのパス.
 */
function loadLegacyBookmarks(): string[] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(LEGACY_STORAGE_KEY) ?? "[]",
    );
    return Array.isArray(parsed)
      ? parsed.filter((p): p is string => typeof p === "string")
      : [];
  } catch (e) {
    log.warn("Failed to load the old bookmarks:", e);
    return [];
  }
}

/**
 * 以前の版が localStorage に保存したブックマークを消します.
 */
function removeLegacyBookmarks(): void {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch (e) {
    log.warn("Failed to delete the old bookmarks:", e);
  }
}

/**
 * ブックマーク (お気に入りディレクトリ) を管理するフック. 設定ファイル (`config.json` の `bookmarks`) に保存します.
 *
 * 設定ファイルにまだブックマークが無い場合は, 以前の版が localStorage に保存したものを取り込みます.
 * localStorage の分は, 設定ファイルに保存されたのを確かめてから (次に起動したときに) 消します.
 * Windows のパスは `\` 区切りにそろえ, 重複を除きます (以前の版で, 区切りが混ざって保存したもの).
 *
 * @param settings - 設定 (`useSettings`). 設定ファイルを読み込めるまでは, 取り込まない.
 * @returns ブックマークの一覧と, 追加・解除の関数.
 */
export function useBookmarks(
  settings: Pick<
    ReturnType<typeof useSettings>,
    "config" | "loaded" | "update"
  >,
) {
  const { config, loaded, update } = settings;
  const saved = config.bookmarks;
  const bookmarks = useMemo(() => uniqueNativePaths(saved ?? []), [saved]);
  /** この起動で, 以前の版のブックマークを取り込んだら true (設定ファイルへの保存を確かめるまで, 元を消さない). */
  const migrated = useRef(false);

  // 以前の版のブックマークを取り込む. 設定ファイルを読めていないうちは, 既定値を保存してしまうので, 取り込まない.
  useEffect(() => {
    if (!loaded) {
      return;
    }
    if (saved !== undefined && saved !== null) {
      if (!migrated.current) {
        removeLegacyBookmarks();
      }
      return;
    }
    const legacy = loadLegacyBookmarks();
    if (legacy.length > 0) {
      migrated.current = true;
      log.info(`Imported the old bookmarks: ${legacy.length}`);
      update({ bookmarks: uniqueNativePaths(legacy) });
    }
  }, [loaded, saved, update]);

  /**
   * ディレクトリをブックマークへ追加します. 登録済みなら, 何もしません (解除は一覧の `x`).
   *
   * @param path - 対象のディレクトリのパス.
   */
  const addBookmark = useCallback(
    (path: string): void => {
      if (!bookmarks.includes(path)) {
        update({ bookmarks: [...bookmarks, path] });
      }
    },
    [bookmarks, update],
  );

  /**
   * ブックマークを解除します.
   *
   * @param paths - 解除するディレクトリのパス.
   */
  const removeBookmark = useCallback(
    (paths: string[]): void =>
      update({ bookmarks: bookmarks.filter((b) => !paths.includes(b)) }),
    [bookmarks, update],
  );

  return { bookmarks, addBookmark, removeBookmark };
}
