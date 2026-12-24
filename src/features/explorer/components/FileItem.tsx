import { Fragment } from "react";
import { DEFAULT_COLUMN_ORDER, type ColumnName } from "../view";
import type { CSSProperties, ReactElement } from "react";
import {
  formatAttributes,
  formatDate,
  formatSize,
} from "../../../utils/formatters";
import type { FileEntry } from "../types";
import { fileKind, kindLabel } from "../../../utils/fileKind";
import FileIcon from "./FileIcon";

/**
 * FileItem コンポーネントのプロパティ.
 */
interface FileItemProps {
  /** 表示するエントリ. */
  file: FileEntry;
  /** カーソルの状態. アクティブなペインでは濃く, 非アクティブなペインでは薄く示す. */
  cursor: "active" | "inactive" | "none";
  /** マークされているかどうか. */
  marked: boolean;
  /** 削除の印 (Dired の `D`) が付いているかどうか. */
  flagged?: boolean;
  /** 詳細 (種類・サイズ・更新日時・属性) を表示するかどうか. */
  showDetails: boolean;
  /** 列を左から並べる順序. */
  columnOrder?: ColumnName[];
  /** 行の高さを測るための ref コールバック (仮想スクロール用). */
  measureRef: (element: HTMLElement | null) => void;
  /** クリック時のハンドラー. */
  onClick: () => void;
  /** ダブルクリック時のハンドラー. */
  onDoubleClick: () => void;
  /** 右クリック時のハンドラー (右クリックした位置を渡す). */
  onContextMenu: (x: number, y: number) => void;
  /** ファイル名列のスタイル. */
  colNameStyle?: CSSProperties;
  /** 種類列のスタイル. */
  colKindStyle?: CSSProperties;
  /** サイズ列のスタイル. */
  colSizeStyle?: CSSProperties;
  /** 日付列のスタイル. */
  colDateStyle?: CSSProperties;
  /** 属性列のスタイル. */
  colAttrStyle?: CSSProperties;
  /** 行全体のスタイル (横にスクロールするときの最小の幅). */
  rowStyle?: CSSProperties;
}

/**
 * ファイル一覧の 1 行分 (名前・種類・サイズ・更新日時・属性).
 *
 * 名前の列には, 長い名前が「…」で省略されていても全体を確認できるよう, 名前をツールチップ (`title`) で付けます.
 *
 * @param props - コンポーネントのプロパティ.
 * @returns 行のReact要素.
 */
export default function FileItem({
  file,
  cursor,
  marked,
  flagged = false,
  showDetails,
  columnOrder = DEFAULT_COLUMN_ORDER,
  measureRef,
  onClick,
  onDoubleClick,
  onContextMenu,
  colNameStyle,
  colKindStyle,
  colSizeStyle,
  colDateStyle,
  colAttrStyle,
  rowStyle,
}: FileItemProps): ReactElement {
  // 名前のほかの列の, 表示する文字列とスタイル
  const details = {
    col_kind: {
      style: colKindStyle,
      text: (f: FileEntry) => kindLabel(f.name, f.is_dir),
    },
    col_size: { style: colSizeStyle, text: formatSize },
    col_date: {
      style: colDateStyle,
      text: (f: FileEntry) => formatDate(f.modified),
    },
    col_attr: { style: colAttrStyle, text: formatAttributes },
  };
  return (
    <li
      ref={measureRef}
      className="file-row"
      style={rowStyle}
      data-cursor={cursor}
      data-marked={marked}
      data-flagged={flagged}
      data-path={file.path}
      data-is-dir={file.is_dir}
      aria-current={cursor === "active" ? "true" : undefined}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu(e.clientX, e.clientY);
      }}
    >
      {(showDetails ? columnOrder : (["col_name"] as const)).map((column) =>
        column === "col_name" ? (
          <Fragment key={column}>
            <FileIcon kind={fileKind(file.name, file.is_dir)} />
            <span
              className="col-name file-name"
              style={colNameStyle}
              title={file.name}
            >
              {file.name}
            </span>
          </Fragment>
        ) : (
          <span
            key={column}
            className={column.replace("_", "-")}
            style={details[column].style}
          >
            {details[column].text(file)}
          </span>
        ),
      )}
    </li>
  );
}
