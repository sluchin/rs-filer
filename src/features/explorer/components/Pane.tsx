import { memo, type ReactElement } from "react";
import type { FileEntry, PaneId, PaneState, SortKey } from "../types";
import type {
  ColumnWidths,
  PaneColumnWidths,
} from "../../../features/settings/types";
import { getParentPath } from "../../../utils/path";
import QuickFilterBar from "../../search/components/QuickFilterBar";
import type { ColumnName } from "../view";
import FileList from "./FileList";
import PathBar from "./PathBar";
import { t } from "../../../i18n";

/**
 * Pane コンポーネントのプロパティ.
 */
export interface PaneProps {
  /** ペイン識別子. */
  paneId: PaneId;
  /** ペインの状態. */
  state: PaneState;
  /** アクティブかどうか. */
  isActive: boolean;
  /** ペインがクリックされたときのハンドラー. */
  onActivate: () => void;
  /** 親ディレクトリへ移動するハンドラー. */
  onParent: () => void;
  /** パス入力の確定ハンドラー. 入力された文字列が渡される. */
  onPathSubmit: (value: string) => void;
  /** 絞り込み文字列の変更ハンドラー. null で絞り込みを解除する. */
  onFilterChange: (value: string | null) => void;
  /** 絞り込み入力中に, カーソルを動かすハンドラー (下向きが正). */
  onFilterMove: (delta: number) => void;
  /** `..` の行クリックのハンドラー. */
  onParentClick: () => void;
  /** 項目クリックのハンドラー. */
  onItemClick: (index: number, file: FileEntry) => void;
  /** 項目ダブルクリックのハンドラー. */
  onItemOpen: (index: number, file: FileEntry) => void;
  /** 項目の右クリックのハンドラー (右クリックした位置を渡す). */
  onItemContextMenu: (
    index: number,
    file: FileEntry,
    x: number,
    y: number,
  ) => void;
  /** 列の見出しを押したときのハンドラー. */
  onSortColumn: (key: SortKey) => void;
  /** パス入力欄の要素を受け取る ref コールバック. */
  pathInputRef: (element: HTMLInputElement | null) => void;
  /** 絞り込み入力欄の要素を受け取る ref コールバック. */
  filterInputRef: (element: HTMLInputElement | null) => void;
  /** ペイン毎の列幅設定. */
  paneColumnWidths: PaneColumnWidths;
  /** ディレクトリごとの列幅設定 (キーはディレクトリのパス). あれば, ペイン毎の設定より優先する. */
  dirColumnWidths?: Record<string, ColumnWidths>;
  /** 列幅が変更されたときのハンドラー (開いているディレクトリのパスと幅を渡す). */
  onColumnWidthChange: (path: string, widths: ColumnWidths) => void;
  /** 列を左から並べる順序. */
  columnOrder?: ColumnName[];
  /** 列の順序が変わったときのハンドラー. */
  onColumnOrderChange?: (order: ColumnName[]) => void;
}

/**
 * 1 つのペイン (パス入力・ファイル一覧).
 *
 * @param props - コンポーネントのプロパティ.
 * @returns ペインのReact要素.
 */
function Pane({
  paneId,
  state,
  isActive,
  onActivate,
  onParent,
  onParentClick,
  onPathSubmit,
  onFilterChange,
  onFilterMove,
  onItemClick,
  onItemOpen,
  onItemContextMenu,
  onSortColumn,
  pathInputRef,
  filterInputRef,
  paneColumnWidths,
  dirColumnWidths,
  onColumnWidthChange,
  columnOrder,
  onColumnOrderChange,
}: PaneProps): ReactElement {
  const columnWidths =
    dirColumnWidths?.[state.currentPath] ?? paneColumnWidths[paneId];
  return (
    <div
      role="region"
      aria-label={`${paneId} pane`}
      data-active={isActive}
      data-pane-id={paneId}
      data-dir={state.currentPath}
      onClick={onActivate}
      className="pane"
    >
      <PathBar
        key={state.currentPath}
        path={state.currentPath}
        onSubmit={onPathSubmit}
        inputRef={pathInputRef}
        label={`${paneId} path`}
      />
      {state.filter !== null && (
        <QuickFilterBar
          value={state.filter}
          onChange={onFilterChange}
          onCancel={() => onFilterChange(null)}
          onMove={onFilterMove}
          inputRef={filterInputRef}
          label={`${paneId} filter`}
        />
      )}
      {state.search !== null && (
        <div className="search-banner" role="status">
          {t(
            state.search.truncated
              ? "{kind}: {query} ({n} items, truncated at the limit) — Esc to return"
              : "{kind}: {query} ({n} items) — Esc to return",
            {
              kind:
                state.search.kind === "name"
                  ? t("Name search")
                  : t("Content search"),
              query: state.search.query,
              n: String(state.files.length),
            },
          )}
        </div>
      )}
      <FileList
        files={state.files}
        selectedIndex={state.selectedIndex}
        isActive={isActive}
        marks={state.marks}
        flags={state.flags}
        showDetails={state.showDetails}
        hasParent={getParentPath(state.currentPath) !== null}
        onParent={onParent}
        onParentClick={onParentClick}
        onItemClick={onItemClick}
        onItemOpen={onItemOpen}
        onItemContextMenu={onItemContextMenu}
        columnWidths={columnWidths}
        columnOrder={columnOrder}
        onColumnOrderChange={onColumnOrderChange}
        sort={state.sort}
        onSortColumn={onSortColumn}
        onColumnWidthChange={(widths) =>
          onColumnWidthChange(state.currentPath, widths)
        }
      />
    </div>
  );
}

/**
 * 1 つのペイン. プロパティが変わらなければ描き直さない (反対側のペインの操作で, 一覧を描き直さないため).
 */
export default memo(Pane);
