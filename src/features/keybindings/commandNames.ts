import { COMMANDS, type Command } from "./types";
export { commonPrefix } from "../../utils/strings";

/** コマンドの説明 (ミニバッファの候補に表示する). */
export const COMMAND_DESCRIPTIONS: Record<Command, string> = {
  cursorUp: "カーソルを上へ",
  cursorDown: "カーソルを下へ",
  pageUp: "1 ページ上へ",
  pageDown: "1 ページ下へ",
  cursorFirst: "先頭へ",
  cursorLast: "末尾へ",
  open: "ディレクトリへ入る / ファイルを開く",
  openExternal: "関連付けられたアプリで開く",
  openEditor: "エディタで開く",
  parent: "親ディレクトリへ移動",
  goto: "パス入力欄へ移動",
  gotoHome: "ホームディレクトリへ移動",
  drives: "ドライブの選択",
  reload: "再読み込み",
  switchPane: "ペイン切り替え",
  mkdir: "ディレクトリ作成",
  touch: "空ファイル作成",
  rename: "名前の変更",
  extract: "アーカイブ (zip, tar, tar.gz) を展開",
  copy: "対向ペインへコピー",
  copyConfirm: "確認してから対向ペインへコピー",
  copyToClipboard: "クリップボードへコピー",
  pasteFromClipboard: "クリップボードから貼り付け",
  copyFullPath: "フルパスを文字としてコピー",
  copyName: "ファイル名 (ディレクトリ名) を文字としてコピー",
  duplicate: "同じディレクトリ内へ名前~ でコピー",
  move: "対向ペインへ移動",
  moveConfirm: "確認してから対向ペインへ移動",
  syncPane: "反対側のペインを同じディレクトリにする",
  preview: "プレビューの表示 / 非表示",
  info: "詳細情報の表示 / 非表示",
  log: "操作ログ",
  delete: "ゴミ箱へ移動",
  deletePermanent: "完全に削除",
  flagDeletion: "削除の印を付けて下へ",
  deleteFlagged: "削除の印を付けたものをゴミ箱へ移動",
  flagPattern: "パターンで削除の印を付ける",
  mark: "マークして下へ",
  unmark: "マーク解除して下へ",
  markAll: "全マーク",
  unmarkAll: "全マーク解除",
  invertMarks: "マーク反転",
  markPattern: "パターンでマーク",
  toggleHidden: "隠しファイルの表示 / 非表示",
  cycleSort: "ソートの切り替え",
  reverseSort: "ソートの順を逆にする",
  toggleDetails: "詳細列の表示 / 非表示",
  filter: "ファイル名の絞り込み",
  findNameDired:
    "サブディレクトリも含めて、名前 (部分一致かワイルドカード) で検索",
  findGrepDired: "サブディレクトリも含めて、ファイルの中身 (正規表現) で検索",
  newTab: "新しいタブ",
  closeTab: "タブを閉じる",
  nextTab: "次のタブ",
  previousTab: "前のタブ",
  cancel: "キャンセル",
  historyBack: "履歴を戻る",
  historyForward: "履歴を進む",
  historyList: "ディレクトリ移動履歴の一覧",
  bookmarks: "ブックマーク一覧",
  recentFiles: "最近開いたファイルの一覧",
  favorites: "お気に入りの一覧",
  addFavorite: "お気に入りへ登録",
  addBookmark: "ブックマークへ登録",
  palette: "コマンドの実行",
  help: "コマンド一覧の表示",
  openTerminal: "カレントディレクトリでターミナルを開く",
  externalCommand: "選択したファイルに外部コマンドを実行",
  cycleTheme: "テーマの切り替え",
  cycleFontSize: "フォントサイズの切り替え",
  resizeColumnWider: "選択中の列を広くする",
  resizeColumnNarrower: "選択中の列を狭くする",
  resetColumnWidths: "アクティブなペインの列幅を既定に戻す",
  toggleTree: "ツリー表示のトグル",
  contextMenu: "右クリックのメニューを開く",
  quit: "終了",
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
