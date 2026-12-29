import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import log from "loglevel";
import BookmarkPane from "./features/bookmarks/components/BookmarkPane";
import HistoryPane from "./features/explorer/components/HistoryPane";
import { useBookmarks } from "./features/bookmarks/hooks/useBookmarks";
import { useFavorites } from "./features/favorites/hooks/useFavorites";
import AboutDialog from "./components/AboutDialog";
import { normalizeColumnOrder } from "./features/explorer/view";
import AppMenu from "./components/AppMenu";
import OperationLogDialog from "./components/OperationLogDialog";
import KeyHintBar from "./components/KeyHintBar";
import StatusBar from "./components/StatusBar";
import DualPaneContainer from "./features/explorer/components/DualPaneContainer";
import { useDiskSpace } from "./features/explorer/hooks/useDiskSpace";
import { useFileList } from "./features/explorer/hooks/useFileList";
import { useMarks } from "./features/explorer/hooks/useMarks";
import { useNavigation } from "./features/explorer/hooks/useNavigation";
import DriveSelector from "./features/explorer/components/DriveSelector";
import type { FileEntry, PaneId, SortKey } from "./features/explorer/types";
import { sortByColumn, sortLabel } from "./features/explorer/view";
import { getBaseName, getParentPath } from "./utils/path";
import CommandPalette from "./features/keybindings/components/CommandPalette";
import HelpDialog from "./features/keybindings/components/HelpDialog";
import { resolveCommandName } from "./features/keybindings/commandNames";
import { useUserKeymap } from "./features/keybindings/hooks/useUserKeymap";
import type { Command } from "./features/keybindings/types";
import { useCommandDispatcher } from "./features/keybindings/hooks/useCommandDispatcher";
import { useFileDrag } from "./features/dragdrop/useFileDrag";
import Toolbar from "./components/Toolbar";
import { resolveKey } from "./features/keybindings/keymap";
import { useKeymap } from "./features/keybindings/useKeymap";
import BackgroundTaskBar from "./features/operations/components/BackgroundTaskBar";
import TaskProgressModal from "./features/operations/components/TaskProgressModal";
import { useTransfer } from "./features/operations/hooks/useTransfer";
import { copyTextToClipboard, newWindow } from "./services/tauriApi";
import InfoPane from "./features/info/components/InfoPane";
import { useDirStats, useItemInfo } from "./features/info/hooks/useItemInfo";
import PreviewPane from "./features/preview/components/PreviewPane";
import { usePreview } from "./features/preview/hooks/usePreview";
import { useNotice } from "./hooks/useNotice";
import { useHistoryNav } from "./hooks/useHistoryNav";
import { useOperationLog } from "./hooks/useOperationLog";
import { useSettings } from "./hooks/useSettings";
import { useAboutMenu } from "./hooks/useAboutMenu";
import { useDialogs } from "./hooks/useDialogs";
import { useStableCallback } from "./hooks/useStableCallback";
import OperationDialog from "./features/operations/components/OperationDialog";
import TabBar from "./features/tabs/components/TabBar";
import { useTabs } from "./features/tabs/hooks/useTabs";
import { useRecentFiles } from "./features/recent/hooks/useRecentFiles";
import { useFileOperations } from "./features/operations/hooks/useFileOperations";
import { installLogForwarding } from "./services/logForwarder";
import TreePane from "./features/tree/components/TreePane";
import ContextMenu from "./components/ContextMenu";
import UpdateNotice from "./components/UpdateNotice";
import {
  removeHistoryEntries,
  removeHistoryEntry,
} from "./features/explorer/history";
import {
  copyChoicesOf,
  copyTextOf,
  type CopyKind,
  type CopyTarget,
} from "./features/explorer/copyText";
import { t } from "./i18n";

// バックエンドのログファイルにも残すため, コンソールへの出力に加えて IPC 経由で転送する.
installLogForwarding();
// 開発環境では debug 以上, 本番では info 以上 (最低限の情報, 警告, エラー) を出力.
if (import.meta.env.DEV) {
  log.setLevel("debug");
} else {
  log.setLevel("info");
}

/**
 * rsfiler のメインアプリケーションコンポーネント.
 *
 * 2 ペインによるディレクトリの閲覧・キーボード中心の操作 (カーソル移動, マーク, ソート・絞り込み,
 * 作成・名前変更・削除, 対向ペインへのコピー・移動, プレビュー・詳細, ブックマーク・移動履歴の一覧, ツリー表示,
 * コマンドパレット・ヘルプ, 外部アプリ・ターミナル・外部コマンド, テーマ・フォントサイズ) を
 * ひとまとめに提供します. キー入力から解決したコマンドは, `useCommandDispatcher` で各機能のフックへ振り分けます.
 *
 * @returns rsfiler のメインUI要素.
 */
export default function App(): ReactElement {
  const [activePane, setActivePane] = useState<PaneId>("left");
  // 「≡」のメニューの「更新を確認」を選ぶたびに増やし, 今すぐ調べ直す頼みにする
  const [updateCheckRequest, setUpdateCheckRequest] = useState(0);
  const pathInputs = useRef<Record<PaneId, HTMLInputElement | null>>({
    left: null,
    right: null,
  });
  const filterInputs = useRef<Record<PaneId, HTMLInputElement | null>>({
    left: null,
    right: null,
  });
  const dialogs = useDialogs();
  const showAbout = useAboutMenu(dialogs.openAbout);
  const {
    bookmarkPanes,
    historyPanes,
    recentPanes,
    favoritePanes,
    treePanes,
    previewOn,
    infoOn,
    copyMenu,
    closeBookmarks,
    closeHistoryList,
    closeRecentFiles,
    closeFavorites,
    closeTree,
    openCopyMenu,
  } = dialogs;
  const paletteHistory = useHistoryNav();
  const operationLog = useOperationLog();
  const { addLog } = operationLog;
  const logError = useCallback(
    (message: string): void => addLog("error", message),
    [addLog],
  );
  const logInfo = useCallback(
    (message: string): void => addLog("info", message),
    [addLog],
  );
  const { notice, notify } = useNotice(logInfo);
  const keymap = useUserKeymap(logError);
  // 一覧の表示中は, 全体のキー操作が無効なので, 一覧を開くキー (キーマップで割り当てたもの) の判定は, 一覧の側で行う.
  // 一覧を開くキーをもう一度押すと一覧は閉じ (トグル), ほかの一覧を開くキーを押すと, その一覧に替わる.
  // `C-x r l` のような続きのキーのある割り当てに備えて, 途中のキーの並びを覚える.
  const listPrefixRef = useRef<string | null>(null);
  const listKeyCacheRef = useRef<{
    event: KeyboardEvent | null;
    command: string | undefined;
  }>({ event: null, command: undefined });
  /**
   * 一覧の表示中に押されたキーを, コマンドにします. 同じキーイベントに対して何度呼んでも, 途中のキーの並びは 1 回だけ進めます.
   *
   * @param e - キーイベント.
   * @returns 決まったコマンド. 続きのキーを待つ間と, 割り当てが無いときは undefined.
   */
  const resolveListKey = useCallback(
    (e: KeyboardEvent): string | undefined => {
      const cache = listKeyCacheRef.current;
      if (cache.event === e) {
        return cache.command;
      }
      // 修飾キー単独の入力は, 途中のキーの並びに影響しない.
      if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) {
        return undefined;
      }
      const { command, prefix } = resolveKey(e, listPrefixRef.current, keymap);
      listPrefixRef.current = prefix ?? null;
      listKeyCacheRef.current = { event: e, command };
      return command;
    },
    [keymap],
  );
  /** 一覧を開くコマンドの, 続きのキーを待っているか (待っている間のキーは, 一覧の操作にしない). */
  const isListPrefixPending = (): boolean => listPrefixRef.current !== null;
  const isListKey = useCallback(
    (command: string) =>
      (e: KeyboardEvent): boolean =>
        resolveListKey(e) === command,
    [resolveListKey],
  );
  const isHistoryListKey = useMemo(() => isListKey("historyList"), [isListKey]);
  const isRecentFilesKey = useMemo(() => isListKey("recentFiles"), [isListKey]);
  const isFavoritesKey = useMemo(() => isListKey("favorites"), [isListKey]);
  const isBookmarksKey = useMemo(() => isListKey("bookmarks"), [isListKey]);
  /**
   * 一覧の表示中に, ほかの一覧を開くキーが押されたら, 今の一覧を閉じてその一覧を開く判定を返す.
   * 続きのキーを待っている間のキーも, 処理したことにする.
   *
   * @param paneId - 一覧を出しているペイン.
   * @param own - その一覧を開くコマンド (このキーでは切り替えない).
   * @returns キーを処理したら true を返す関数.
   */
  const switchListKey =
    (paneId: PaneId, own: string) =>
    (e: KeyboardEvent): boolean => {
      const command = resolveListKey(e);
      const opens = {
        bookmarks: dialogs.openBookmarks,
        favorites: dialogs.openFavorites,
        recentFiles: dialogs.openRecentFiles,
        historyList: dialogs.openHistoryList,
      } as const;
      if (command === "palette") {
        // どの一覧の表示中でも, M-x でコマンドを実行できる
        dialogs.openPalette();
        return true;
      }
      if (command === undefined || command === own || !(command in opens)) {
        return isListPrefixPending();
      }
      opens[command as keyof typeof opens](paneId);
      return true;
    };
  const settings = useSettings();
  const bookmarks = useBookmarks(settings);
  const favorites = useFavorites(settings);
  const {
    leftPane,
    rightPane,
    error,
    setError,
    updatePane,
    loadDirectory,
    invalidateLoads,
    searchPane,
    setView,
    moveCursor,
  } = useFileList(logError);
  /** エラーを表示し, 操作ログにも記録する. */
  const reportError = useCallback(
    (message: string | null): void => {
      setError(message);
      if (message !== null) {
        logError(message);
      }
    },
    [setError, logError],
  );
  /** 通知を出す. 前のエラーが残っていると通知が隠れるので, エラーは消す. */
  const notifyDone = useCallback(
    (message: string): void => {
      setError(null);
      notify(message);
    },
    [setError, notify],
  );
  const tabs = useTabs({
    leftPane,
    rightPane,
    activePane,
    setActivePane,
    overlays: dialogs.overlays,
    setOverlays: dialogs.setOverlays,
    updatePane,
    loadDirectory,
    invalidateLoads,
    notify: notifyDone,
  });
  const paneDeps = {
    activePane,
    leftPane,
    rightPane,
    loadDirectory,
    setError: reportError,
  };
  const navigation = useNavigation(paneDeps);
  const recentFiles = useRecentFiles(settings.config.recent_files_limit);
  const operations = useFileOperations(paneDeps, recentFiles.record);
  const transfer = useTransfer({
    ...paneDeps,
    updatePane,
    notify: notifyDone,
    openConfirm: operations.openConfirm,
    openPrompt: operations.openPrompt,
    openChoice: operations.openChoice,
  });
  const marks = useMarks(activePane, updatePane, moveCursor, reportError);
  const activeState = activePane === "left" ? leftPane : rightPane;
  const { handleEnter } = navigation;
  const { openExternal, openPath } = operations;

  /**
   * 指定したペインのカーソル位置の項目を開く. ディレクトリなら入り, ファイルなら外部アプリで開く.
   * 再帰検索の結果の中のファイルは, 開かずに, そのファイルのあるディレクトリを開いて, ファイルにカーソルを合わせる.
   */
  const openEntry = useCallback(
    (pane: PaneId, file: FileEntry | undefined): void => {
      if (!file) {
        return;
      }
      const searching =
        (pane === "left" ? leftPane : rightPane).search !== null;
      const parent = getParentPath(file.path);
      if (file.is_dir) {
        handleEnter(pane, file);
      } else if (searching && parent !== null) {
        loadDirectory(pane, parent, { selectName: getBaseName(file.path) });
      } else {
        openExternal();
      }
    },
    [leftPane, rightPane, handleEnter, loadDirectory, openExternal],
  );

  /**
   * 対象のフルパスか名前を, 文字としてクリップボードへコピーする.
   */
  const copyText = useCallback(
    (target: CopyTarget, kind: CopyKind): void => {
      const text = copyTextOf(target, kind);
      copyTextToClipboard(text)
        .then(() => notifyDone(t("Copied: {text}", { text })))
        .catch((e) => reportError(String(e)));
    },
    [notifyDone, reportError],
  );

  /** ペインを切り替える. */
  const switchPane = useCallback(
    (): void => setActivePane((p) => (p === "left" ? "right" : "left")),
    [],
  );

  // 列の順序 (同じ配列を渡し続けて, ペインを描き直さない)
  const columnOrder = useMemo(
    () => normalizeColumnOrder(settings.config.column_order),
    [settings.config.column_order],
  );

  /** キー入力から解決されたコマンドを実行する. */
  const runCommand = useCommandDispatcher({
    activePane,
    leftPane,
    rightPane,
    switchPane,
    fileList: { moveCursor, loadDirectory, searchPane, setView },
    navigation,
    operations,
    transfer,
    marks,
    settings,
    bookmarks,
    favorites,
    tabs,
    panels: dialogs,
    pathInputs,
    filterInputs,
    openEntry,
    copyText,
    reportError,
  });

  /**
   * コマンドパレットで実行されたコマンド名を, コマンドとして実行する.
   */
  const executeCommandName = (name: string): void => {
    // コマンドパレットは常に有効なコマンド名を渡すので, command は必ず求まる.
    const command = resolveCommandName(name) as Command;
    paletteHistory.record(name);
    dialogs.closePalette();
    runCommand(command);
  };

  // ダイアログ・パレット・ブックマークや履歴の一覧など, 文字入力や別の操作を待っている間は,
  // グローバルなキー操作 (カーソル移動など) を無効にする. アクティブなペインのみを見るのは,
  // 一覧をブックマーク・履歴に差し替えていても, 反対側のペインは通常どおり操作できるようにするため.
  const keysEnabled =
    operations.dialog === null &&
    navigation.drives === null &&
    !dialogs.isBlocking(activePane) &&
    (transfer.task === null || transfer.background);
  const pending = useKeymap(runCommand, keysEnabled, keymap);

  // ドロップしたものは, コピーか移動かを尋ねる (誤ってドラッグしても, 何も起きないように)
  useFileDrag({
    panes: { left: leftPane, right: rightPane },
    onDrop: (sources, destDir) => {
      if (operations.dialog !== null) {
        return;
      }
      const place = (kind: "copy" | "move"): void =>
        void transfer.placeInto(kind, sources, destDir, false);
      operations.openChoice(
        t("Drop files"),
        t('Copy or move {n} items to "{dir}"?', {
          n: String(sources.length),
          dir: destDir,
        }),
        [
          { key: "c", label: t("Copy"), run: () => place("copy") },
          { key: "m", label: t("Move"), run: () => place("move") },
          { key: "n", label: t("Cancel"), run: () => {} },
        ],
      );
    },
  });

  /**
   * 項目クリック時に, ペインをアクティブにしてカーソルを移す.
   */
  const handleItemClick = useCallback(
    (pane: PaneId, index: number): void => {
      setActivePane(pane);
      updatePane(pane, (p) => ({ ...p, selectedIndex: index }));
    },
    [updatePane],
  );

  // 列の見出しを押したら, その列で並べ替える (同じ列なら向きを逆にする).
  const handleSortColumn = useCallback(
    (pane: PaneId, key: SortKey): void => {
      setActivePane(pane);
      setView(pane, (prev) => ({ sort: sortByColumn(prev.sort, key) }));
    },
    [setView],
  );

  // メニューの「ファイルを開く」は, カーソルを移したあとの状態で動かすため, 常に最新の関数を呼ぶ.
  const openEntryLatest = useStableCallback(openEntry);

  /**
   * 項目の右クリック時に, その項目にカーソルを移して, コピーのメニューを開く.
   */
  const handleItemContextMenu = useCallback(
    (pane: PaneId, index: number, file: FileEntry, x: number, y: number) => {
      handleItemClick(pane, index);
      openCopyMenu({
        target: { path: file.path, name: file.name, isDir: file.is_dir },
        x,
        y,
        onOpen: file.is_dir ? undefined : () => openEntryLatest(pane, file),
      });
    },
    [handleItemClick, openCopyMenu, openEntryLatest],
  );

  /**
   * 項目ダブルクリック時に, その項目を開く.
   */
  const handleItemOpen = useStableCallback(
    (pane: PaneId, index: number, file: FileEntry): void => {
      handleItemClick(pane, index);
      openEntry(pane, file);
    },
  );

  // ペインへ渡すハンドラーは, 変わらない関数にする (片方のペインの操作で, もう片方のペインを描き直さないため).
  const handleParent = useStableCallback(navigation.handleParentDir);
  const handleParentClick = useStableCallback((pane: PaneId): void =>
    handleItemClick(pane, -1),
  );
  const handlePathSubmit = useStableCallback(
    (pane: PaneId, value: string): void => {
      loadDirectory(pane, value);
    },
  );
  const handleFilterChange = useStableCallback(
    (pane: PaneId, value: string | null): void =>
      setView(pane, { filter: value }),
  );
  const handleFilterMove = useStableCallback(
    (pane: PaneId, delta: number): void => moveCursor(pane, delta),
  );
  const registerPathInput = useCallback(
    (pane: PaneId, element: HTMLInputElement | null): void => {
      pathInputs.current[pane] = element;
    },
    [],
  );
  const registerFilterInput = useCallback(
    (pane: PaneId, element: HTMLInputElement | null): void => {
      filterInputs.current[pane] = element;
    },
    [],
  );

  const disk = useDiskSpace(activeState.currentPath);
  const cursorFile = activeState.files[activeState.selectedIndex];
  // 詳細は, カーソル位置の項目 (`..` の行や空のディレクトリでは, 開いているディレクトリ) について表示する.
  const infoState = useItemInfo(
    infoOn ? (cursorFile?.path ?? activeState.currentPath) : null,
  );
  const dirStatsState = useDirStats(
    infoOn && infoState.status === "ready" && infoState.info.kind === "dir"
      ? infoState.info.path
      : null,
  );
  const previewState = usePreview(
    previewOn && cursorFile && !cursorFile.is_dir ? cursorFile.path : null,
  );

  /**
   * ペインの通常表示を差し替える内容.
   * プレビュー・詳細は対向ペイン, ブックマーク・履歴・ツリーは要求したペイン (どちらも左右両方あり得る) に出す.
   */
  const paneOverrides: Partial<Record<PaneId, ReactElement>> = {};
  if (previewOn) {
    paneOverrides[activePane === "left" ? "right" : "left"] = (
      <PreviewPane name={cursorFile?.name ?? ""} state={previewState} />
    );
  }
  if (infoOn) {
    paneOverrides[activePane === "left" ? "right" : "left"] = (
      <InfoPane info={infoState} stats={dirStatsState} />
    );
  }
  (["left", "right"] as const).forEach((paneId) => {
    if (!bookmarkPanes[paneId]) {
      return;
    }
    paneOverrides[paneId] = (
      <BookmarkPane
        key={`${paneId}-bookmarks`}
        paneId={paneId}
        isActive={activePane === paneId}
        bookmarks={bookmarks.bookmarks}
        onActivate={() => setActivePane(paneId)}
        onSelect={(path) => {
          closeBookmarks(paneId);
          loadDirectory(paneId, path);
        }}
        onRemove={bookmarks.removeBookmark}
        onContextMenu={(path, x, y) => {
          setActivePane(paneId);
          openCopyMenu({
            target: { path, name: getBaseName(path), isDir: true },
            x,
            y,
            noDuplicate: true,
            onRemove: () => bookmarks.removeBookmark([path]),
          });
        }}
        onCancel={() => closeBookmarks(paneId)}
        onSwitchPane={switchPane}
        isToggleKey={isBookmarksKey}
        onOtherListKey={switchListKey(paneId, "bookmarks")}
      />
    );
  });
  (["left", "right"] as const).forEach((paneId) => {
    if (!favoritePanes[paneId]) {
      return;
    }
    // ファイルのあるディレクトリへ移り, そのファイルにカーソルを合わせる
    const revealFavorite = (path: string): void => {
      const parent = getParentPath(path);
      if (parent !== null) {
        closeFavorites(paneId);
        loadDirectory(paneId, parent, { selectName: getBaseName(path) });
      }
    };
    paneOverrides[paneId] = (
      <BookmarkPane
        key={`${paneId}-favorites`}
        paneId={paneId}
        isActive={activePane === paneId}
        bookmarks={favorites.favorites}
        title={t("Favorites")}
        emptyText={t("Nothing is registered.")}
        isFiles
        onActivate={() => setActivePane(paneId)}
        onSelect={(path) => {
          closeFavorites(paneId);
          openPath(path);
        }}
        onRemove={favorites.removeFavorite}
        onReveal={revealFavorite}
        onContextMenu={(path, x, y) => {
          setActivePane(paneId);
          openCopyMenu({
            target: { path, name: getBaseName(path), isDir: false },
            x,
            y,
            onReveal: () => revealFavorite(path),
            noDuplicate: true,
            onRemove: () => favorites.removeFavorite([path]),
          });
        }}
        onCancel={() => closeFavorites(paneId)}
        onSwitchPane={switchPane}
        isToggleKey={isFavoritesKey}
        onOtherListKey={switchListKey(paneId, "favorites")}
      />
    );
  });
  (["left", "right"] as const).forEach((paneId) => {
    if (!recentPanes[paneId]) {
      return;
    }
    // ファイルのあるディレクトリへ移り, そのファイルにカーソルを合わせる
    const revealRecent = (path: string): void => {
      const parent = getParentPath(path);
      if (parent !== null) {
        closeRecentFiles(paneId);
        loadDirectory(paneId, parent, { selectName: getBaseName(path) });
      }
    };
    paneOverrides[paneId] = (
      <BookmarkPane
        key={`${paneId}-recent`}
        paneId={paneId}
        isActive={activePane === paneId}
        bookmarks={recentFiles.files}
        title={t("Recent files")}
        isFiles
        emptyText={t("No files have been opened.")}
        onActivate={() => setActivePane(paneId)}
        onSelect={(path) => {
          closeRecentFiles(paneId);
          openPath(path);
        }}
        onRemove={recentFiles.remove}
        onReveal={revealRecent}
        onContextMenu={(path, x, y) => {
          setActivePane(paneId);
          openCopyMenu({
            target: { path, name: getBaseName(path), isDir: false },
            x,
            y,
            onReveal: () => revealRecent(path),
            noDuplicate: true,
            onRemove: () => recentFiles.remove([path]),
          });
        }}
        onCancel={() => closeRecentFiles(paneId)}
        onSwitchPane={switchPane}
        isToggleKey={isRecentFilesKey}
        onOtherListKey={switchListKey(paneId, "recentFiles")}
      />
    );
  });
  (["left", "right"] as const).forEach((paneId) => {
    if (!historyPanes[paneId]) {
      return;
    }
    const state = paneId === "left" ? leftPane : rightPane;
    paneOverrides[paneId] = (
      <HistoryPane
        paneId={paneId}
        isActive={activePane === paneId}
        onActivate={() => setActivePane(paneId)}
        history={state.history}
        historyIndex={state.historyIndex}
        onSelect={(path, index) => {
          closeHistoryList(paneId);
          loadDirectory(paneId, path, { historyIndex: index });
        }}
        onRemove={(indexes) =>
          updatePane(paneId, (p) => ({
            ...p,
            ...removeHistoryEntries(p, indexes),
          }))
        }
        onContextMenu={(path, index, x, y) => {
          setActivePane(paneId);
          openCopyMenu({
            target: { path, name: getBaseName(path), isDir: true },
            x,
            y,
            noDuplicate: true,
            onRemove: () =>
              updatePane(paneId, (p) => ({
                ...p,
                ...removeHistoryEntry(p, index),
              })),
          });
        }}
        onCancel={() => closeHistoryList(paneId)}
        onSwitchPane={switchPane}
        isToggleKey={isHistoryListKey}
        onOtherListKey={switchListKey(paneId, "historyList")}
      />
    );
  });
  (["left", "right"] as const).forEach((paneId) => {
    if (!treePanes[paneId]) {
      return;
    }
    const state = paneId === "left" ? leftPane : rightPane;
    paneOverrides[paneId] = (
      <TreePane
        paneId={paneId}
        rootPath={state.currentPath}
        showHidden={state.showHidden}
        // 検索の結果の表示中は, 一覧が検索の結果なので, 使わない
        rootEntries={state.search === null ? state.allFiles : undefined}
        isActive={activePane === paneId}
        onActivate={() => setActivePane(paneId)}
        onSelect={(path, isDir) => {
          if (!isDir) {
            // ファイルは, ツリーを残したまま, 外部アプリで開く.
            openPath(path);
            return;
          }
          closeTree(paneId);
          loadDirectory(paneId, path);
        }}
        keysEnabled={operations.dialog === null && copyMenu === null}
        onCreateDirectory={operations.startMkdirAt}
        onRename={operations.startRenameAt}
        onDelete={(path, name, permanent, onDone) =>
          transfer.startDeletePaths([{ path, name }], permanent, onDone)
        }
        onOpenExternal={openPath}
        onCopyMenu={(target, x, y) => {
          setActivePane(paneId);
          openCopyMenu({
            target,
            x,
            y,
            onOpen: target.isDir ? undefined : () => openPath(target.path),
          });
        }}
        onCopyText={copyText}
        onCancel={() => closeTree(paneId)}
        onSwitchPane={switchPane}
      />
    );
  });

  return (
    <div
      className="app"
      data-theme={settings.config.theme}
      data-font-size={settings.config.font_size}
    >
      <Toolbar
        disabled={!keysEnabled}
        onCommand={runCommand}
        onCheckForUpdates={() => setUpdateCheckRequest((n) => n + 1)}
      />
      <TabBar
        tabs={tabs.tabs}
        onSelect={tabs.selectTab}
        onClose={tabs.closeTab}
        onCloseRight={tabs.closeTabsToRight}
        onCloseOthers={tabs.closeOtherTabs}
        onReorder={tabs.reorderTab}
        onNew={() => tabs.newTab(true)}
        trailing={
          <AppMenu
            onCommand={keysEnabled ? runCommand : undefined}
            onNewTab={() => tabs.newTab(true)}
            onNewWindow={() =>
              newWindow().catch((e) => log.error("new window failed", e))
            }
            onCheckForUpdates={() => setUpdateCheckRequest((n) => n + 1)}
            onAbout={showAbout}
          />
        }
      />
      <UpdateNotice
        enabled={settings.config.check_for_updates}
        checkRequest={updateCheckRequest}
      />
      <div className="app-body">
        <DualPaneContainer
          activePane={activePane}
          leftPane={leftPane}
          rightPane={rightPane}
          onActivate={setActivePane}
          onParent={handleParent}
          onParentClick={handleParentClick}
          onPathSubmit={handlePathSubmit}
          onFilterChange={handleFilterChange}
          onFilterMove={handleFilterMove}
          onItemClick={handleItemClick}
          onItemOpen={handleItemOpen}
          onItemContextMenu={handleItemContextMenu}
          onSortColumn={handleSortColumn}
          overrides={paneOverrides}
          registerPathInput={registerPathInput}
          registerFilterInput={registerFilterInput}
          paneColumnWidths={settings.config.pane_column_widths}
          dirColumnWidths={settings.config.dir_column_widths}
          onColumnWidthChange={settings.updateDirColumnWidth}
          columnOrder={columnOrder}
          onColumnOrderChange={(order) =>
            settings.update({ column_order: order })
          }
        />
      </div>
      {/* コマンド入力・作成・名前変更・削除確認・ドライブ選択は,
          ダイアログではなく画面下部のミニバッファ (xyzzy/Emacs 風) に表示する.
          ブックマーク・履歴・ツリーは, ペインの表示そのものを差し替える (paneOverrides). */}
      {operations.dialog && (
        <OperationDialog
          dialog={operations.dialog}
          onClose={operations.closeDialog}
        />
      )}
      {navigation.drives && (
        <DriveSelector
          drives={navigation.drives}
          onSelect={navigation.selectDrive}
          onClose={navigation.closeDrives}
        />
      )}
      {dialogs.paletteOpen && (
        <CommandPalette
          value={dialogs.paletteValue}
          onChange={dialogs.setPaletteValue}
          onExecute={executeCommandName}
          onHistory={(delta) => {
            const found = paletteHistory.move(delta, dialogs.paletteValue);
            if (found !== null) {
              dialogs.setPaletteValue(found);
            }
          }}
          onClose={dialogs.closePalette}
        />
      )}
      {copyMenu && (
        <ContextMenu
          x={copyMenu.x}
          y={copyMenu.y}
          items={[
            ...(copyMenu.onOpen
              ? [{ label: t("Open file"), onSelect: copyMenu.onOpen }]
              : []),
            ...copyChoicesOf(copyMenu.target).map(({ kind, label }) => ({
              label,
              onSelect: () => copyText(copyMenu.target, kind),
            })),
            ...(copyMenu.onReveal
              ? [
                  {
                    label: t("Go to the directory"),
                    onSelect: copyMenu.onReveal,
                  },
                ]
              : []),
            ...(copyMenu.onRemove
              ? [
                  {
                    label: t("Remove from the list"),
                    onSelect: copyMenu.onRemove,
                  },
                ]
              : []),
            ...(copyMenu.noDuplicate
              ? []
              : [
                  {
                    label: t("Duplicate"),
                    onSelect: () => transfer.duplicatePath(copyMenu.target),
                  },
                ]),
          ]}
          onClose={dialogs.closeCopyMenu}
        />
      )}
      {dialogs.helpOpen && (
        <HelpDialog keymap={keymap} onClose={dialogs.closeHelp} />
      )}
      <KeyHintBar mode={treePanes[activePane] ? "tree" : "list"} />
      {transfer.task && transfer.background && (
        <BackgroundTaskBar task={transfer.task} onCancel={transfer.cancel} />
      )}
      <StatusBar
        error={error}
        // プレフィクスキー入力中は, 続きを待っていることが分かるよう通知の末尾に付け足す.
        notice={pending ? `${notice ?? ""} [${pending}-]`.trim() : notice}
        currentName={
          activeState.selectedIndex < 0 ? ".." : (cursorFile?.name ?? "")
        }
        info={[
          sortLabel(activeState.sort),
          t("Marks: {n}", { n: String(activeState.marks.length) }),
          ...(activeState.flags.length > 0
            ? [
                t("Deletion flags: {n}", {
                  n: String(activeState.flags.length),
                }),
              ]
            : []),
          ...(activeState.showHidden ? [] : [t("Hidden files are not shown")]),
        ].join(" / ")}
        disk={disk}
      />
      {transfer.task && !transfer.background && (
        <TaskProgressModal
          task={transfer.task}
          onCancel={transfer.cancel}
          onBackground={transfer.sendToBackground}
        />
      )}
      {dialogs.about !== null && (
        <AboutDialog info={dialogs.about} onClose={dialogs.closeAbout} />
      )}
      {dialogs.logOpen && (
        <OperationLogDialog
          entries={operationLog.entries}
          onClose={dialogs.closeLog}
        />
      )}
    </div>
  );
}
