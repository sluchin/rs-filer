/**
 * キー入力から呼び出されるファイラのコマンド識別子の一覧.
 */
export const COMMANDS = [
  "cursorUp",
  "cursorDown",
  "pageUp",
  "pageDown",
  "cursorFirst",
  "cursorLast",
  "open",
  "openExternal",
  "openEditor",
  "parent",
  "goto",
  "gotoHome",
  "drives",
  "reload",
  "switchPane",
  "mkdir",
  "touch",
  "rename",
  "extract",
  "copy",
  "copyConfirm",
  "copyToClipboard",
  "cutToClipboard",
  "pasteFromClipboard",
  "copyFullPath",
  "copyName",
  "contextMenu",
  "duplicate",
  "move",
  "moveConfirm",
  "syncPane",
  "preview",
  "info",
  "log",
  "delete",
  "deletePermanent",
  "flagDeletion",
  "deleteFlagged",
  "flagPattern",
  "mark",
  "unmark",
  "markAll",
  "unmarkAll",
  "invertMarks",
  "markPattern",
  "toggleHidden",
  "cycleSort",
  "reverseSort",
  "toggleDetails",
  "filter",
  "findNameDired",
  "findGrepDired",
  "newTab",
  "closeTab",
  "nextTab",
  "previousTab",
  "cancel",
  "historyBack",
  "historyForward",
  "historyList",
  "bookmarks",
  "recentFiles",
  "favorites",
  "addFavorite",
  "addBookmark",
  "palette",
  "help",
  "openTerminal",
  "externalCommand",
  "cycleTheme",
  "cycleFontSize",
  "resizeColumnWider",
  "resizeColumnNarrower",
  "resetColumnWidths",
  "toggleTree",
  "quit",
] as const;

/**
 * キー入力から呼び出されるファイラのコマンド識別子.
 */
export type Command = (typeof COMMANDS)[number];

/**
 * キー入力を解決した結果.
 */
export interface KeyResolution {
  /** 実行するコマンド. 対応するコマンドが無い場合は undefined. */
  command?: Command;
  /** 次のキーを待つプレフィクス (`C-x` など). 待たない場合は undefined. */
  prefix?: string;
}
