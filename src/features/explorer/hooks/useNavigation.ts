import { useCallback, useState } from "react";
import loglevel from "loglevel";
import { listDrives } from "../../../services/tauriApi";
import { getBaseName, getParentPath } from "../../../utils/path";
import type { PaneDeps } from "./useFileList";
import type { FileEntry, PaneId } from "../types";

/** この機能のロガー. */
const log = loglevel.getLogger("explorer");

/**
 * ディレクトリ移動 (親へ・入る・再読み込み・履歴・ドライブ切り替え) を扱うフック.
 *
 * @param deps - ペインの状態と操作.
 * @returns 移動用のハンドラーとドライブ選択の状態.
 */
export function useNavigation({
  activePane,
  leftPane,
  rightPane,
  loadDirectory,
  setError,
}: PaneDeps) {
  /** ドライブ選択に表示するドライブ一覧. null の場合は非表示. */
  const [drives, setDrives] = useState<string[] | null>(null);

  /**
   * 指定したペインを 1 つ上の親ディレクトリへ移動し, 元のディレクトリにカーソルを合わせます.
   *
   * @param pane - 対象のペイン識別子.
   */
  const handleParentDir = useCallback(
    (pane: PaneId): void => {
      const current = pane === "left" ? leftPane : rightPane;
      const parent = getParentPath(current.currentPath);
      if (parent !== null) {
        loadDirectory(pane, parent, {
          selectName: getBaseName(current.currentPath),
        });
      }
    },
    [leftPane, rightPane, loadDirectory],
  );

  /**
   * ディレクトリの中へ入ります.
   *
   * @param pane - 対象のペイン識別子.
   * @param file - 入るディレクトリ.
   */
  const handleEnter = useCallback(
    (pane: PaneId, file: FileEntry): void => {
      loadDirectory(pane, file.path);
    },
    [loadDirectory],
  );

  /**
   * アクティブなペインを再読み込みします. カーソル位置は維持されます.
   */
  const handleReload = useCallback((): void => {
    const current = activePane === "left" ? leftPane : rightPane;
    loadDirectory(activePane, current.currentPath, { keepCursor: true });
  }, [activePane, leftPane, rightPane, loadDirectory]);

  /**
   * アクティブなペインを, 履歴の中で前後に移動します. 端では何もしません.
   *
   * @param delta - 移動量 (-1 で戻る, 1 で進む).
   */
  const handleHistory = useCallback(
    (delta: number): void => {
      const current = activePane === "left" ? leftPane : rightPane;
      const index = current.historyIndex + delta;
      if (index >= 0 && index < current.history.length) {
        loadDirectory(activePane, current.history[index], {
          historyIndex: index,
        });
      }
    },
    [activePane, leftPane, rightPane, loadDirectory],
  );

  /**
   * 反対側のペインを, アクティブなペインと同じディレクトリへ移動します.
   */
  const handleSyncPane = useCallback((): void => {
    const current = activePane === "left" ? leftPane : rightPane;
    loadDirectory(
      activePane === "left" ? "right" : "left",
      current.currentPath,
    );
  }, [activePane, leftPane, rightPane, loadDirectory]);

  /**
   * ドライブ選択を開きます.
   */
  const showDrives = useCallback(async (): Promise<void> => {
    try {
      setError(null);
      setDrives(await listDrives());
    } catch (e) {
      log.error("Failed to get the drive list:", e);
      setError(String(e));
    }
  }, [setError]);

  /**
   * ドライブ選択を閉じます.
   */
  const closeDrives = useCallback((): void => setDrives(null), []);

  /**
   * 選択されたドライブのルートへ, アクティブなペインを移動します.
   *
   * @param root - ドライブのルートパス.
   */
  const selectDrive = useCallback(
    (root: string): void => {
      setDrives(null);
      loadDirectory(activePane, root);
    },
    [activePane, loadDirectory],
  );

  return {
    drives,
    handleParentDir,
    handleEnter,
    handleReload,
    handleHistory,
    handleSyncPane,
    showDrives,
    closeDrives,
    selectDrive,
  };
}
