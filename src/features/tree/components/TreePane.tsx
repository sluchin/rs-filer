import { useEffect, type ReactElement } from "react";
import type { FileEntry, PaneId } from "../../explorer/types";
import type { TreeNode } from "../types";
import { useTree } from "../hooks/useTree";
import FileIcon from "../../explorer/components/FileIcon";
import { useScrollToEnd } from "../../../hooks/useScrollToEnd";
import { fileKind } from "../../../utils/fileKind";
import { getParentPath } from "../../../utils/path";
import type { CopyKind, CopyTarget } from "../../explorer/copyText";
import { t } from "../../../i18n";

/**
 * TreePane コンポーネントのプロパティ.
 */
interface TreePaneProps {
  /** このビューが差し替えているペイン. 表示用のラベルにのみ使う. */
  paneId: PaneId;
  /** ツリーの根にするディレクトリ (ペインのカレントディレクトリ). */
  rootPath: string;
  /** 隠しファイル・隠しディレクトリを表示するかどうか. */
  showHidden: boolean;
  /** 根の直下の項目 (ペインの一覧が読み込み済みのもの). 渡すと, 根を読み込み直さずに, すぐ表示する. */
  rootEntries?: FileEntry[];
  /** このペインがアクティブかどうか. アクティブな間だけ, キー操作を受け付ける. */
  isActive: boolean;
  /** このペインをアクティブにするハンドラー (クリック時). */
  onActivate: () => void;
  /** ディレクトリまたはファイルを選んだ (`Enter` またはダブルクリック) ときのハンドラー. ファイルは開く. */
  onSelect: (path: string, isDir: boolean) => void;
  /** 入力中など, ツリーのキー操作を受け付けてはいけないとき (ダイアログを開いている間) は false. */
  keysEnabled: boolean;
  /**
   * 新しいディレクトリを作る (`N` / `+`) ハンドラー. 作成先のディレクトリの絶対パスと, 作成できたときに
   * 呼ぶ関数 (作成したディレクトリの名前を渡す) を受け取る.
   */
  onCreateDirectory: (
    parentPath: string,
    onCreated: (name: string) => void,
  ) => void;
  /**
   * 名前を変える (`r` / `F2`) ハンドラー. 項目の絶対パスと今の名前, 変更できたときに呼ぶ関数 (新しい名前を渡す)
   * を受け取る.
   */
  onRename: (
    path: string,
    name: string,
    onRenamed: (name: string) => void,
  ) => void;
  /**
   * 削除する (`d` / `Delete` はゴミ箱へ, `D` / `Shift+Delete` は完全に削除) ハンドラー. 項目の絶対パスと名前,
   * 完全に削除するか, 削除の処理が終わったときに呼ぶ関数を受け取る.
   */
  onDelete: (
    path: string,
    name: string,
    permanent: boolean,
    onDone: () => void,
  ) => void;
  /** カーソル位置の項目 (ディレクトリも可) を, 外部アプリで開く (`x`) ハンドラー. ツリーは残す. */
  onOpenExternal: (path: string) => void;
  /** 右クリックのメニュー (フルパスや名前のコピー) を開くハンドラー. 対象と, 右クリックした位置を受け取る. */
  onCopyMenu: (target: CopyTarget, x: number, y: number) => void;
  /** カーソル位置の項目のフルパス (`M-w`) か名前 (`M-n`) を, 文字としてコピーするハンドラー. */
  onCopyText: (target: CopyTarget, kind: CopyKind) => void;
  /** 通常のファイル一覧へ戻る (`t` / `Esc` / `C-g`) ハンドラー. */
  onCancel: () => void;
  /** `Tab` で, もう一方のペインをアクティブにするハンドラー. */
  onSwitchPane: () => void;
}

/**
 * 展開マークを出すノードか. 配下の有無を確認して, 何かあると分かったディレクトリだけに出す.
 *
 * @param node - ノード.
 * @returns 出す場合は true.
 */
function hasMark(node: TreeNode): boolean {
  return node.isDir && node.checked && !node.empty;
}

/**
 * ペインのファイル一覧を, ツリー形式の表示に差し替えるビュー.
 *
 * ペインのカレントディレクトリ配下を, ディレクトリの展開・折り畳みができるツリーで表示します.
 * ファイルはディレクトリの後ろに並べます (展開はできません).
 * `Enter` またはダブルクリックで, ディレクトリならそのディレクトリへ移動して, 通常のファイル一覧に戻ります.
 * ファイルなら, ツリーを残したまま, 関連付けられた外部アプリで開きます.
 * 名前には, 長い名前が省略されていても全体を確認できるよう, ツールチップ (`title`) を付けます.
 * `x` でも, カーソル位置の項目 (ディレクトリを含む) を外部アプリで開きます.
 * `N` で, カーソル位置のディレクトリの下に, `+` で, ツリーの根の直下に, 新しいディレクトリを作ります (作ったものが
 * ツリーに加わり, カーソルが合います). `r` / `F2` で名前の変更, `d` / `Delete` でゴミ箱へ, `D` / `Shift+Delete` で
 * 完全に削除します (通常の一覧と同じキーで, ツリーに反映します).
 * 行を右クリックすると, その行にカーソルを合わせて, フルパスや名前をコピーするメニューを開きます.
 * `M-w` でフルパスを, `M-n` で名前を, 文字としてコピーします (通常の一覧と同じ).
 *
 * @param props - コンポーネントのプロパティ.
 * @returns ツリー形式のペインのReact要素.
 */
export default function TreePane({
  paneId,
  rootPath,
  showHidden,
  rootEntries,
  isActive,
  onActivate,
  onSelect,
  keysEnabled,
  onCreateDirectory,
  onRename,
  onDelete,
  onOpenExternal,
  onCopyMenu,
  onCopyText,
  onCancel,
  onSwitchPane,
}: TreePaneProps): ReactElement {
  const {
    rows,
    cursorPath,
    setCursorPath,
    moveCursor,
    expandOrChild,
    collapseOrParent,
    expandDeep,
    collapseDeep,
    refresh,
  } = useTree(rootPath, showHidden, rootEntries);
  const { ref: pathRef } = useScrollToEnd<HTMLDivElement>(rootPath);

  useEffect(() => {
    // アクティブでない間は, もう一方のペインの操作を優先し, ツリーのキー操作を受け付けない.
    // ダイアログ (名前の入力など) を開いている間も, 入力したキーでツリーを動かさない.
    if (!isActive || !keysEnabled) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (
        (e.key === "ArrowDown" || e.key === "j" || e.key === "n") &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey
      ) {
        e.preventDefault();
        moveCursor(1);
      } else if (
        (e.key === "ArrowUp" || e.key === "k" || e.key === "p") &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey
      ) {
        e.preventDefault();
        moveCursor(-1);
      } else if ((e.key === "ArrowRight" || e.key === "l") && !e.shiftKey) {
        e.preventDefault();
        expandOrChild();
      } else if ((e.key === "ArrowRight" || e.key === "L") && e.shiftKey) {
        e.preventDefault();
        expandDeep();
      } else if ((e.key === "ArrowLeft" || e.key === "h") && !e.shiftKey) {
        e.preventDefault();
        collapseOrParent();
      } else if ((e.key === "ArrowLeft" || e.key === "H") && e.shiftKey) {
        e.preventDefault();
        collapseDeep();
      } else if (e.key === "Enter") {
        e.preventDefault();
        const row = rows.find((r) => r.node.path === cursorPath);
        if (row) {
          onSelect(row.node.path, row.node.isDir);
        }
      } else if (
        (e.key === "N" || e.key === "+") &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        // ディレクトリ作成. `N`: カーソル位置のディレクトリの下 (ファイルなら, そのファイルのあるディレクトリ.
        // 何も無ければツリーの根). `+`: 通常の一覧と同じく, いま開いているディレクトリ (ツリーの根) の直下.
        e.preventDefault();
        // ファイルの行の親は, ツリーの行が根の下にあるので, 必ずある.
        const row = rows.find((r) => r.node.path === cursorPath);
        const parent =
          e.key === "+" || !row
            ? rootPath
            : row.node.isDir
              ? row.node.path
              : (getParentPath(row.node.path) as string);
        onCreateDirectory(parent, (name) => void refresh(parent, name));
      } else if (
        (e.key === "r" || e.key === "F2") &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        // 名前の変更. 通常の一覧の `r` / `F2` と同じ.
        e.preventDefault();
        const row = rows.find((r) => r.node.path === cursorPath);
        if (row) {
          // ツリーの行は根の下にあるので, 親は必ずある
          const parent = getParentPath(row.node.path) as string;
          onRename(
            row.node.path,
            row.node.name,
            (name) => void refresh(parent, name),
          );
        }
      } else if (
        (e.key === "d" || e.key === "D" || e.key === "Delete") &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        // 削除. `d` / `D` / `Delete`: ゴミ箱へ. `Shift+Delete`: 完全に削除 (通常の一覧と同じ).
        // ツリーにはマークが無いので, `d` も削除の印を付けずすぐに確認する.
        e.preventDefault();
        const row = rows.find((r) => r.node.path === cursorPath);
        if (row) {
          // ツリーの行は根の下にあるので, 親は必ずある
          const parent = getParentPath(row.node.path) as string;
          const permanent = e.key === "Delete" && e.shiftKey;
          onDelete(
            row.node.path,
            row.node.name,
            permanent,
            () => void refresh(parent),
          );
        }
      } else if (
        (e.key === "x" || e.key === "W") &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        // 通常の一覧の `x` と `W` (外部アプリで開く) と同じ. 全体のキー操作は無効なので, ここで代わりに行う.
        e.preventDefault();
        if (cursorPath) {
          onOpenExternal(cursorPath);
        }
      } else if (
        (e.key === "w" || (e.key === "n" && e.altKey)) &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        // 通常の一覧の `M-w` (フルパスをコピー), `M-n` と `w` (名前をコピー) と同じ.
        e.preventDefault();
        const row = rows.find((r) => r.node.path === cursorPath);
        if (row) {
          onCopyText(
            {
              path: row.node.path,
              name: row.node.name,
              isDir: row.node.isDir,
            },
            e.key === "w" && e.altKey ? "fullPath" : "name",
          );
        }
      } else if (
        e.key === "t" ||
        e.key === "T" ||
        e.key === "Escape" ||
        (e.ctrlKey && e.key === "g")
      ) {
        e.preventDefault();
        onCancel();
      } else if (e.key === "Tab") {
        // 全体のキー操作 (ペイン切り替えを含む) は無効になっているので, ここで代わりに行う.
        e.preventDefault();
        onSwitchPane();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  return (
    <div
      role="region"
      aria-label={`${paneId} pane`}
      data-active={isActive}
      className="pane"
      onClick={onActivate}
    >
      <div className="path-bar tree-path" title={rootPath} ref={pathRef}>
        {rootPath}
      </div>
      <div className="file-list">
        <ul role="tree" className="file-rows">
          {rows.length === 0 && (
            <li className="file-row">
              <span className="col-name">{t("(empty)")}</span>
            </li>
          )}
          {rows.map(({ node, depth }) => (
            <li
              key={node.path}
              role="treeitem"
              aria-expanded={hasMark(node) ? node.expanded : undefined}
              aria-level={depth + 1}
              className="file-row"
              data-cursor={
                node.path !== cursorPath
                  ? "none"
                  : isActive
                    ? "active"
                    : "inactive"
              }
              ref={(el) => {
                if (el && node.path === cursorPath) {
                  el.scrollIntoView?.({ block: "nearest" });
                }
              }}
              onClick={() => setCursorPath(node.path)}
              onDoubleClick={() => onSelect(node.path, node.isDir)}
              onContextMenu={(e) => {
                // 右クリックした行に, カーソルを合わせてから, メニューを開く.
                e.preventDefault();
                setCursorPath(node.path);
                onCopyMenu(
                  { path: node.path, name: node.name, isDir: node.isDir },
                  e.clientX,
                  e.clientY,
                );
              }}
            >
              <span
                className="col-name"
                style={{ paddingLeft: `${depth * 16}px` }}
                title={node.name}
              >
                {/* 展開の向きは, 同じ ▶ を回転して表す (▼ は別の文字で大きさが変わるため). */}
                <span
                  className="tree-icon"
                  data-expanded={hasMark(node) && node.expanded}
                >
                  {hasMark(node) ? "▶" : ""}
                </span>
                <FileIcon kind={fileKind(node.name, node.isDir)} />
                {node.isDir ? `${node.name}/` : node.name}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
