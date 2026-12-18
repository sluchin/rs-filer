import type { ReactElement } from "react";
import { t } from "../i18n";

/** 画面下部に表示するキー操作の案内. */
const HINTS: string[] = [
  "Tab:Pane",
  "T:Tree",
  "n/p:Move",
  "PgUp/PgDn:Page",
  "Home/End:First/Last",
  "Enter:Open",
  "^:Parent",
  "M-g:Path",
  "M-d:Drive",
  "c:Copy",
  "R:Move",
  "O:Sync",
  "v:Preview",
  "I:Details",
  "d:Flag",
  "x:Delete flagged",
  "D:Delete",
  "r:Rename",
  "+:mkdir",
  "C-x C-f:New file",
  "W:Run",
  "e:Edit",
  "g:Reload",
  "m:Mark",
  "u:Unmark",
  "t:Invert",
  "*:Mark many",
  ".:Hidden",
  "s:Sort",
  "(:Columns",
  "/:Filter",
  "w:Copy name",
  "C-x r l:Bookmarks",
  "C-x f l:Favorites",
  "C-x D r:History",
  "C-x C-r:Recent files",
  "M-←/→:History",
  "M-x:Command",
  "?:Help",
  "L:Log",
  "q:Quit",
];

/** ツリー表示中に表示するキー操作の案内 (`TreePane.tsx` で処理するキー). */
const TREE_HINTS: string[] = [
  "Tab:Pane",
  "n/p:Move",
  "→/l:Expand",
  "←/h:Collapse/Parent",
  "S-→/L:Expand 3 levels",
  "S-←/H:Collapse all",
  "Enter:Open",
  "x:Run",
  "N:mkdir",
  "+:mkdir at root",
  "r:Rename",
  "d/D:Delete",
  "S-Del:Delete permanently",
  "w:Copy name",
  "T/Esc:Back",
];

/**
 * KeyHintBar コンポーネントのプロパティ.
 */
interface KeyHintBarProps {
  /** 案内の種類. 通常のファイル一覧は `list`, アクティブなペインがツリー表示のときは `tree`. */
  mode?: "list" | "tree";
}

/**
 * キー操作の案内バー. xyzzy のファイラと同様に, 画面下部へ並べて表示します.
 *
 * 窓の幅が狭いときは, 案内と案内の間で折り返します (1 つの案内を, 途中で分けない).
 * アクティブなペインがツリー表示のときは, ツリーで使うキーの案内に切り替えます.
 *
 * @param props - コンポーネントのプロパティ.
 * @returns 案内バーのReact要素.
 */
export default function KeyHintBar({
  mode = "list",
}: KeyHintBarProps): ReactElement {
  const hints = mode === "tree" ? TREE_HINTS : HINTS;
  return (
    <div className="key-hint-bar" data-mode={mode}>
      {hints.map((hint) => (
        <span key={hint} className="key-hint">
          {t(hint)}
        </span>
      ))}
    </div>
  );
}
