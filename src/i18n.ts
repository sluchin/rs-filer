/**
 * 画面の文字列の多言語化. 元の文字列は英語で, キーも英語の文字列にする.
 * 言語は, バックエンドが環境変数 (`LC_ALL`, `LC_MESSAGES`, `LANG`), 無ければ OS の表示言語から決める. 取れなければ, `navigator.language` を使う.
 * 翻訳が無い言語と, 翻訳が無い文字列は, 英語のまま出す.
 */

/** 翻訳の表 (英語の文字列から, その言語の文字列へ). */
type Catalog = Record<string, string>;

/** 日本語. */
const JA: Catalog = {
  "Version {version} is available": "新しい版 {version} があります",
  "Version {version} will be installed when you quit":
    "新しい版 {version} は、終了するときに入れ替えます",
  "Could not download version {version}":
    "新しい版 {version} をダウンロードできませんでした",
  Update: "更新する",
  "Downloading...": "ダウンロード中...",
  "Open the release page": "リリースページを開く",
  "Check for updates": "更新を確認",
  "No updates found": "新しい版はありません",
  "No such file or directory": "ファイルかディレクトリがありません",
  "Permission denied": "権限がありません",
  "File exists": "すでにあります",
  "Is a directory": "ディレクトリです",
  "Not a directory": "ディレクトリではありません",
  "Directory not empty": "ディレクトリが空ではありません",
  "Read-only file system": "読み取り専用のファイルシステムです",
  "No space left on device": "空き容量がありません",
  "Invalid argument": "引数が正しくありません",
  "File name too long": "ファイルの名前が長すぎます",
  "Move the cursor up": "カーソルを上へ",
  "Move the cursor down": "カーソルを下へ",
  "Up one page": "1 ページ上へ",
  "Down one page": "1 ページ下へ",
  "Go to the first item": "先頭へ",
  "Go to the last item": "末尾へ",
  "Enter the directory / open the file": "ディレクトリへ入る / ファイルを開く",
  "Open with the associated app": "関連付けられたアプリで開く",
  "Open in the editor": "エディタで開く",
  "Go to the parent directory": "親ディレクトリへ移動",
  "Go to the path field": "パス入力欄へ移動",
  "Go to the home directory": "ホームディレクトリへ移動",
  "Select a drive": "ドライブの選択",
  Reload: "再読み込み",
  "Switch the pane": "ペイン切り替え",
  "Create a directory": "ディレクトリ作成",
  "Create an empty file": "空ファイル作成",
  Rename: "名前の変更",
  "Extract an archive (zip, tar, tar.gz)":
    "アーカイブ (zip, tar, tar.gz) を展開",
  "Copy to the opposite pane": "対向ペインへコピー",
  "Confirm, then copy to the opposite pane": "確認してから対向ペインへコピー",
  "Copy to the clipboard": "クリップボードへコピー",
  "Paste from the clipboard": "クリップボードから貼り付け",
  "Copy the full path as text": "フルパスを文字としてコピー",
  "Copy the file (directory) name as text":
    "ファイル名 (ディレクトリ名) を文字としてコピー",
  "Copy to the same directory as name~": "同じディレクトリ内へ名前~ でコピー",
  "Move to the opposite pane": "対向ペインへ移動",
  "Confirm, then move to the opposite pane": "確認してから対向ペインへ移動",
  "Open the same directory in the other pane":
    "反対側のペインを同じディレクトリにする",
  "Show / hide the preview": "プレビューの表示 / 非表示",
  "Show / hide the details": "詳細情報の表示 / 非表示",
  "Operation log": "操作ログ",
  "Move to the trash": "ゴミ箱へ移動",
  "Delete permanently": "完全に削除",
  "Cannot use the trash": "ゴミ箱を使えません",
  "The trash cannot be used. {n} items will be moved to {dir}.":
    "ゴミ箱を使えません. {n} 件を {dir} へ移動します.",
  "Moved {n} items to the home trash: {dir} {where}":
    "{n} 件をホームのゴミ箱へ移動しました: {dir} {where}",
  Toolbar: "ツールバー",
  Cut: "切り取り",
  Paste: "貼り付け",
  "Cut to the clipboard": "クリップボードへ切り取り",
  "Cut {n} items": "{n} 件を切り取りました",
  "The items are already in this directory.": "このディレクトリにあるものです.",
  "Drop files": "ドロップ",
  'Copy or move {n} items to "{dir}"?':
    '{n} 件を "{dir}" へコピーか移動しますか?',
  "File is in use by another program: {path}":
    "他のプログラムが開いているため, 削除できません: {path}",
  "Cannot move a directory that contains the home trash: {path}":
    "ホームのゴミ箱を含むディレクトリは移せません: {path}",
  "Flag for deletion and move down": "削除の印を付けて下へ",
  "Move the flagged items to the trash": "削除の印を付けたものをゴミ箱へ移動",
  "Flag for deletion by pattern": "パターンで削除の印を付ける",
  "Mark and move down": "マークして下へ",
  "Unmark and move down": "マーク解除して下へ",
  "Mark all": "全マーク",
  "Unmark all": "全マーク解除",
  "Invert the marks": "マーク反転",
  "Mark by pattern": "パターンでマーク",
  "Show / hide hidden files": "隠しファイルの表示 / 非表示",
  "Cycle the sort": "ソートの切り替え",
  "Reverse the sort order": "ソートの順を逆にする",
  "Show / hide the detail columns": "詳細列の表示 / 非表示",
  "Filter by file name": "ファイル名の絞り込み",
  "Search by name (substring or wildcard), including subdirectories":
    "サブディレクトリも含めて、名前 (部分一致かワイルドカード) で検索",
  "Search by file contents (regular expression), including subdirectories":
    "サブディレクトリも含めて、ファイルの中身 (正規表現) で検索",
  "New tab": "新しいタブ",
  "Close the tab": "タブを閉じる",
  "Next tab": "次のタブ",
  "Previous tab": "前のタブ",
  Cancel: "キャンセル",
  "Go back in the history": "履歴を戻る",
  "Go forward in the history": "履歴を進む",
  "List the directory history": "ディレクトリ移動履歴の一覧",
  "List the bookmarks": "ブックマーク一覧",
  "List the recent files": "最近開いたファイルの一覧",
  "List the favorites": "お気に入りの一覧",
  "Add to the favorites": "お気に入りへ登録",
  "Add to the bookmarks": "ブックマークへ登録",
  "Run a command": "コマンドの実行",
  "Show the list of commands": "コマンド一覧の表示",
  "Open a terminal in the current directory":
    "カレントディレクトリでターミナルを開く",
  "Run an external command on the selected file":
    "選択したファイルに外部コマンドを実行",
  "Cycle the theme": "テーマの切り替え",
  "Cycle the font size": "フォントサイズの切り替え",
  "Widen the selected column": "選択中の列を広くする",
  "Narrow the selected column": "選択中の列を狭くする",
  "Reset the column widths of the active pane":
    "アクティブなペインの列幅を既定に戻す",
  "Toggle the tree view": "ツリー表示のトグル",
  "Open the context menu": "右クリックのメニューを開く",
  Quit: "終了",
  "Tab:Pane": "Tab:ペイン",
  "T:Tree": "T:ツリー",
  "n/p:Move": "n/p:移動",
  "PgUp/PgDn:Page": "PgUp/PgDn:ページ",
  "Home/End:First/Last": "Home/End:先頭/末尾",
  "Enter:Open": "Enter:開く",
  "^:Parent": "^:親DIR",
  "M-g:Path": "M-g:パス",
  "M-d:Drive": "M-d:ドライブ",
  "c:Copy": "c:コピー",
  "R:Move": "R:移動",
  "O:Sync": "O:同期",
  "v:Preview": "v:プレビュー",
  "I:Details": "I:詳細情報",
  "d:Flag": "d:削除の印",
  "x:Delete flagged": "x:削除実行",
  "D:Delete": "D:削除",
  "r:Rename": "r:名前変更",
  "+:mkdir": "+:mkdir",
  "C-x C-f:New file": "C-x C-f:新規ファイル",
  "W:Run": "W:実行",
  "e:Edit": "e:編集",
  "g:Reload": "g:リロード",
  "m:Mark": "m:マーク",
  "u:Unmark": "u:解除",
  "t:Invert": "t:反転",
  "*:Mark many": "*:一括マーク",
  ".:Hidden": ".:隠し",
  "s:Sort": "s:ソート",
  "(:Columns": "(:詳細",
  "/:Filter": "/:絞込",
  "w:Copy name": "w:名前コピー",
  "C-x r l:Bookmarks": "C-x r l:ブックマーク",
  "C-x f l:Favorites": "C-x f l:お気に入り",
  "C-x D r:History": "C-x D r:移動履歴",
  "C-x C-r:Recent files": "C-x C-r:最近のファイル",
  "M-←/→:History": "M-←/→:履歴",
  "M-x:Command": "M-x:コマンド",
  "?:Help": "?:ヘルプ",
  "L:Log": "L:ログ",
  "q:Quit": "q:終了",
  "→/l:Expand": "→/l:展開",
  "←/h:Collapse/Parent": "←/h:折畳/親",
  "S-→/L:Expand 3 levels": "S-→/L:3階層展開",
  "S-←/H:Collapse all": "S-←/H:全折畳",
  "x:Run": "x:実行",
  "N:mkdir": "N:mkdir",
  "+:mkdir at root": "+:根にmkdir",
  "d/D:Delete": "d/D:削除",
  "S-Del:Delete permanently": "S-Del:完全削除",
  "T/Esc:Back": "T/Esc:戻る",
  "Copied: {text}": "コピーしました: {text}",
  Favorites: "お気に入り",
  "Nothing is registered.": "登録されていません.",
  "Recent files": "最近開いたファイル",
  "No files have been opened.": "開いたファイルはありません.",
  "Open file": "ファイルを開く",
  "Go to the directory": "ディレクトリへ移動",
  "Remove from the list": "一覧から削除",
  Duplicate: "複製",
  "Marks: {n}": "マーク: {n}",
  "Deletion flags: {n}": "削除の印: {n}",
  "Hidden files are not shown": "隠しファイル非表示",
  "About {name}": "{name} について",
  Version: "バージョン",
  License: "ライセンス",
  Repository: "リポジトリ",
  Close: "閉じる",
  Menu: "メニュー",
  "New window": "新しいウィンドウ",
  "There is no log.": "ログはありません.",
  "Error: {error}": "エラー: {error}",
  "{text}... ({count} characters omitted)": "{text}... ({count} 文字を省略)",
  "{n} bytes": "{n} バイト",
  Bookmarks: "ブックマーク",
  "Nothing matches.": "一致するものがありません.",
  "Directory history": "移動履歴",
  Current: "現在地",
  "{kind}: {query} ({n} items, truncated at the limit) — Esc to return":
    "{kind}: {query} ({n} 件, 上限で打ち切り) — Esc で戻る",
  "{kind}: {query} ({n} items) — Esc to return":
    "{kind}: {query} ({n} 件) — Esc で戻る",
  "Name search": "名前の検索",
  "Content search": "内容の検索",
  "Copy the full path": "フルパスをコピー",
  "Copy the directory name": "ディレクトリ名をコピー",
  "Copy the file name": "ファイル名をコピー",
  "Invalid pattern: {error}": "パターンが不正です: {error}",
  Name: "名前",
  Extension: "拡張子",
  Size: "サイズ",
  Modified: "更新日時",
  "File name": "ファイル名",
  Attributes: "属性",
  "There is nothing to preview.": "プレビューできる項目がありません.",
  "Loading...": "読み込み中...",
  "Beginning only": "先頭のみ",
  "(empty)": "(空)",
  "Close tab: {label}": "タブを閉じる: {label}",
  "Close this tab": "このタブを閉じる",
  "Close all tabs to the right": "右のタブを全て閉じる",
  "Close all other tabs": "他のタブを全て閉じる",
  "The last tab cannot be closed": "最後のタブは閉じられません",
  "Left: {left} / Right: {right}": "左: {left} / 右: {right}",
  "Invalid key notation: {spec}": "キーの表記が不正です: {spec}",
  "No such command: {command} ({spec})":
    "コマンドが存在しません: {command} ({spec})",
  "Keymap settings: {warning}": "キーマップ設定: {warning}",
  Commands: "コマンド一覧",
  Key: "キー",
  Command: "コマンド",
  Description: "説明",
  "Aliases (enter in the command palette):": "別名 (コマンドパレットで入力可):",
  "No matching command.": "該当するコマンドがありません.",
  "{n} items match.": "{n} 件が一致しています.",
  "Command name": "コマンド名",
  Candidates: "候補",
  "No item is selected.": "対象の項目が選択されていません.",
  "Flag for deletion by pattern (e.g. *.tmp or /regex/)":
    "パターンで削除の印 (例: *.tmp または /正規表現/)",
  "Mark by pattern (e.g. *.txt or /regex/)":
    "パターンでマーク (例: *.txt または /正規表現/)",
  "find-name-dired (part of a name, or a wildcard such as *.txt)":
    "find-name-dired (名前の一部か、ワイルドカード *.txt)",
  "find-grep-dired (a regular expression for the file contents)":
    "find-grep-dired (ファイルの中身の正規表現)",
  "Select a file to add to the favorites.":
    "お気に入りに登録するファイルを選んでください.",
  "Run an external command (e.g. xdg-open %f)":
    "外部コマンド実行 (例: xdg-open %f)",
  Yes: "はい",
  No: "いいえ",
  Copying: "コピー中",
  Moving: "移動中",
  Deleting: "削除中",
  "Background task": "バックグラウンドの処理",
  "Preparing...": "準備中...",
  Progress: "進捗",
  "Cancelling...": "中断しています...",
  Abort: "中断",
  "Cancel (C-g)": "中断 (C-g)",
  Background: "バックグラウンド",
  "Create a new directory": "新規ディレクトリ作成",
  "Create a new file": "新規ファイル作成",
  "Not an extractable archive: {name}":
    "展開できるアーカイブではありません: {name}",
  "Extract to": "展開先",
  "Extract an archive": "アーカイブの展開",
  "Open with an external app": "外部アプリで開く",
  " and more": " ほか",
  " Warning: {n} items ({names}) are newer at the destination, so they would be overwritten by older ones.":
    " 警告: {n} 件 ({names}) は, 配置先のほうが更新日時が新しく, 古いもので上書きすることになります.",
  "{n} items already exist ({names}).{warning} Overwrite and {verb}? (y/n)":
    "{n} 件が既に存在します ({names}).{warning} 上書きして{verb}しますか? (y/n)",
  " Warning: it is newer at the destination, so it would be overwritten by an older one.":
    " 警告: 配置先のほうが更新日時が新しく, 古いもので上書きすることになります.",
  '"{name}" already exists ({position}/{total}).{warning} Overwrite?':
    "「{name}」は既に存在します ({position}/{total}).{warning} 上書きしますか?",
  Copy: "コピー",
  Move: "移動",
  Delete: "削除",
  "{shown} and {rest} more": "{shown} ほか {rest} 件",
  " → to: {dir}": " → 先: {dir}",
  "(from: {sources}{dest})": "(元: {sources}{dest})",
  "{name} from {from} / to {to}": "{name} 元 {from} / 先 {to}",
  " (overwrite: {parts})": " (上書き: {parts})",
  "Another copy, move or delete is running. Run it after that finishes.":
    "別のコピー・移動・削除を実行中です. 終わってから実行してください.",
  "{verb} cancelled ({done}/{total} items processed) {where}":
    "{verb}を中断しました ({done}/{total} 件処理済み) {where}",
  "{verb} done: {n} items {where}{overwrites}":
    "{verb}しました: {n} 件 {where}{overwrites}",
  "Overwrite for {verb}": "{verb}の上書き",
  "Overwrite all": "全て上書き",
  "Copy only one item.": "1 件だけコピーしてください.",
  "Copy with a new name": "名前を付けてコピー",
  '{verb} {n} items to "{dir}"? (y/n)':
    "{n} 件を「{dir}」へ{verb}しますか? (y/n)",
  "The opposite pane has the same directory. Open a different directory.":
    "対向ペインが同じディレクトリです. 別のディレクトリを開いてください.",
  '"{name}"': "「{name}」",
  "{n} items": "{n} 件",
  "Permanently delete {what}? This cannot be undone. (y/n)":
    "{what}を完全に削除しますか? 元に戻せません. (y/n)",
  "Move {what} to the trash? (y/n)": "{what}をゴミ箱へ移動しますか? (y/n)",
  "No items are flagged for deletion (flag with d)":
    "削除の印の付いた項目がありません (d で印を付ける)",
  "The clipboard is empty.": "クリップボードが空です.",
  "Copied {n} items": "{n} 件をコピーしました",
  File: "ファイル",
  Directory: "ディレクトリ",
  Image: "画像",
  Video: "動画",
  Audio: "音声",
  Archive: "圧縮",
  PDF: "PDF",
  Document: "文書",
  Spreadsheet: "表計算",
  Presentation: "プレゼンテーション",
  "Source code": "ソースコード",
  Script: "スクリプト",
  Executable: "実行ファイル",
  "Settings file": "設定",
  Text: "テキスト",
  Font: "フォント",
  "Symbolic link": "シンボリックリンク",
  Other: "その他",
  "Calculating...": "計算中...",
  "Partial (time or count limit)": "途中まで (時間または数の上限)",
  "{n} unreadable items": "読めない項目 {n} 件",
  "Files {files} / Directories {dirs} / {size}{suffix}":
    "ファイル {files} / ディレクトリ {dirs} / {size}{suffix}",
  "Read-only": "読み取り専用",
  Hidden: "隠し",
  Location: "場所",
  Type: "種類",
  "Link target": "リンク先",
  Created: "作成日時",
  Accessed: "アクセス日時",
  None: "なし",
  Permissions: "権限",
  "Direct children": "直下",
  "Files {files} / Directories {dirs}":
    "ファイル {files} / ディレクトリ {dirs}",
  "Total below": "配下の合計",
  Details: "詳細",
  "There is nothing to show details for.": "詳細を表示できる項目がありません.",
  "The recursive search thread terminated abnormally: {e}":
    "再帰検索のスレッドが異常終了: {e}",
  "The content search thread terminated abnormally: {e}":
    "内容の検索のスレッドが異常終了: {e}",
  "Could not get the home directory.":
    "ホームディレクトリを取得できませんでした.",
};

/** 言語ごとの翻訳の表. */
const CATALOGS: Record<string, Catalog> = { ja: JA };

/**
 * ロケール (`ja-JP` など) から, 言語 (`ja`) を取り出す.
 *
 * @param locale - ロケール. 無ければ英語.
 * @returns 言語の符号 (小文字).
 */
export function languageOf(locale: string | undefined): string {
  return (locale ?? "en").split(/[-_]/)[0].toLowerCase();
}

let current = languageOf(navigator.language);

/**
 * 使う言語を決める.
 *
 * @param language - 言語の符号 (`ja`, `en` など).
 */
export function setLanguage(language: string): void {
  current = language;
}

/**
 * 使っている言語を返す.
 *
 * @returns 言語の符号.
 */
export function getLanguage(): string {
  return current;
}

/**
 * 文字列を, 使っている言語にする. 翻訳が無ければ, 元の (英語の) 文字列.
 * 文字列の中の `{名前}` は, `values` の値に替える.
 *
 * @param text - 英語の文字列.
 * @param values - `{名前}` に入れる値.
 * @returns 翻訳した文字列.
 */
export function t(text: string, values: Record<string, string> = {}): string {
  const translated = CATALOGS[current]?.[text] ?? text;
  return translated.replace(
    /\{(\w+)\}/g,
    (match, name: string) => values[name] ?? match,
  );
}

/**
 * ファイル操作の失敗の文 (`パス: 理由 (os error 番号)`) の, 理由を訳す.
 * 理由は OS が返す英語の文で, 翻訳の表に無い理由は, そのまま返す. `: ` の無い文は, 全体を理由として扱う.
 *
 * @param message - 失敗の文.
 * @returns 訳した文.
 */
export function translateError(message: string): string {
  const at = message.lastIndexOf(": ");
  const head = at < 0 ? "" : message.slice(0, at + 2);
  const tail = message.slice(head.length);
  const suffix = / \(os error \d+\)$/.exec(tail)?.[0] ?? "";
  const reason = tail.slice(0, tail.length - suffix.length);
  return `${head}${t(reason)}${suffix}`;
}

/**
 * 値を含む英語の文 (バックエンドの失敗の文) を, 使っている言語にする.
 * 翻訳の表の `{名前}` を含む文字列を, 型として照合して, 値を入れ替える. 合う型が無ければ, そのまま返す.
 *
 * @param message - バックエンドの失敗の文 (英語).
 * @returns 翻訳した文字列.
 */
export function translateMessage(message: string): string {
  const catalog = CATALOGS[current];
  if (catalog === undefined) return message;
  if (catalog[message] !== undefined) return catalog[message];
  for (const [source, translated] of Object.entries(catalog)) {
    if (!source.includes("{")) continue;
    const names: string[] = [];
    const pattern = source
      .split(/\{(\w+)\}/)
      .map((part, index) => {
        if (index % 2 === 0) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        names.push(part);
        return "([\\s\\S]*)";
      })
      .join("");
    const found = new RegExp(`^${pattern}$`).exec(message);
    if (found === null) continue;
    const values: Record<string, string> = {};
    names.forEach((name, index) => {
      values[name] = found[index + 1];
    });
    return translated.replace(/\{(\w+)\}/g, (_match, name: string) =>
      translateError(values[name]),
    );
  }
  return translateError(message);
}

/**
 * バックエンドから, 環境変数か OS の設定で決めた言語を取って, 使う言語にする. 取れなければ, `navigator.language` のまま.
 */
export async function initLanguage(): Promise<void> {
  try {
    // 静的に取り込むと, 試験の準備 (setup.ts) が, IPC を差し替える前に, 取り込んでしまう
    const { commands } = await import("@/bindings");
    setLanguage(await commands.uiLanguage());
  } catch {
    // 言語が取れなければ, ブラウザーの言語のまま使う
  }
}
