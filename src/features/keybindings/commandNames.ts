import { COMMANDS, type Command } from "./types";
export { commonPrefix } from "../../utils/strings";

/** コマンドの説明 (ミニバッファの候補に表示する). */
export const COMMAND_DESCRIPTIONS: Record<Command, string> = {
  cursorUp: "Move the cursor up",
  cursorDown: "Move the cursor down",
  pageUp: "Up one page",
  pageDown: "Down one page",
  cursorFirst: "Go to the first item",
  cursorLast: "Go to the last item",
  open: "Enter the directory / open the file",
  openExternal: "Open with the associated app",
  openEditor: "Open in the editor",
  parent: "Go to the parent directory",
  goto: "Go to the path field",
  gotoHome: "Go to the home directory",
  drives: "Select a drive",
  reload: "Reload",
  switchPane: "Switch the pane",
  mkdir: "Create a directory",
  touch: "Create an empty file",
  rename: "Rename",
  extract: "Extract an archive (zip, tar, tar.gz)",
  copy: "Copy to the opposite pane",
  copyConfirm: "Confirm, then copy to the opposite pane",
  copyToClipboard: "Copy to the clipboard",
  cutToClipboard: "Cut to the clipboard",
  pasteFromClipboard: "Paste from the clipboard",
  copyFullPath: "Copy the full path as text",
  copyName: "Copy the file (directory) name as text",
  duplicate: "Copy to the same directory as name~",
  move: "Move to the opposite pane",
  moveConfirm: "Confirm, then move to the opposite pane",
  syncPane: "Open the same directory in the other pane",
  preview: "Show / hide the preview",
  info: "Show / hide the details",
  log: "Operation log",
  delete: "Move to the trash",
  deletePermanent: "Delete permanently",
  flagDeletion: "Flag for deletion and move down",
  deleteFlagged: "Move the flagged items to the trash",
  flagPattern: "Flag for deletion by pattern",
  mark: "Mark and move down",
  unmark: "Unmark and move down",
  markAll: "Mark all",
  unmarkAll: "Unmark all",
  invertMarks: "Invert the marks",
  markPattern: "Mark by pattern",
  toggleHidden: "Show / hide hidden files",
  cycleSort: "Cycle the sort",
  reverseSort: "Reverse the sort order",
  toggleDetails: "Show / hide the detail columns",
  filter: "Filter by file name",
  findNameDired:
    "Search by name (substring or wildcard), including subdirectories",
  findGrepDired:
    "Search by file contents (regular expression), including subdirectories",
  newTab: "New tab",
  closeTab: "Close the tab",
  nextTab: "Next tab",
  previousTab: "Previous tab",
  cancel: "Cancel",
  historyBack: "Go back in the history",
  historyForward: "Go forward in the history",
  historyList: "List the directory history",
  bookmarks: "List the bookmarks",
  recentFiles: "List the recent files",
  favorites: "List the favorites",
  addFavorite: "Add to the favorites",
  addBookmark: "Add to the bookmarks",
  palette: "Run a command",
  help: "Show the list of commands",
  openTerminal: "Open a terminal in the current directory",
  externalCommand: "Run an external command on the selected file",
  cycleTheme: "Cycle the theme",
  cycleFontSize: "Cycle the font size",
  resizeColumnWider: "Widen the selected column",
  resizeColumnNarrower: "Narrow the selected column",
  resetColumnWidths: "Reset the column widths of the active pane",
  toggleTree: "Toggle the tree view",
  contextMenu: "Open the context menu",
  quit: "Quit",
};

/** コマンド名の別名 (xyzzy のファイラのコマンド名). */
const ALIASES: Record<string, Command> = {
  refresh: "reload",
  find: "filter",
  "find-name-dired": "findNameDired",
  "find-grep-dired": "findGrepDired",
  up: "parent",
  copy_as: "duplicate",
  exit: "quit",
  recentf: "recentFiles",
  "recentf-open-files": "recentFiles",
};

/**
 * ミニバッファで入力できるコマンド名の一覧を返します. コマンド名の自分自身 (`palette`) は含みません.
 *
 * @returns 名前順のコマンド名 (別名を含む).
 */
export function commandNames(): string[] {
  return [
    ...COMMANDS.filter((c) => c !== "palette"),
    ...Object.keys(ALIASES),
  ].sort();
}

/**
 * ミニバッファで入力されたコマンド名を, コマンドにします.
 *
 * @param name - 入力されたコマンド名 (大文字小文字を区別しない).
 * @returns コマンド. 存在しない場合や `palette` の場合は null.
 */
export function resolveCommandName(name: string): Command | null {
  const wanted = name.trim().toLowerCase();
  const found =
    COMMANDS.find((c) => c.toLowerCase() === wanted) ??
    Object.entries(ALIASES).find(([alias]) => alias === wanted)?.[1];
  return found && found !== "palette" ? found : null;
}
