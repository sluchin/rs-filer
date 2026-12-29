import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import QuickFilterBar from "../../search/components/QuickFilterBar";
import { useVirtualRows } from "../hooks/useVirtualRows";
import { filterIndexes, moveListCursor, scrollPathList } from "../pathList";
import PathItem from "./PathItem";
import type { PaneId } from "../types";
import { t } from "../../../i18n";

/**
 * HistoryPane コンポーネントのプロパティ.
 */
interface HistoryPaneProps {
  /** このビューが差し替えているペイン. 表示用のラベルにのみ使う. */
  paneId: PaneId;
  /** このペインがアクティブかどうか. アクティブな間だけ, 一覧のキー操作を受け付ける. */
  isActive: boolean;
  /** このペインをアクティブにするハンドラー (クリック時). */
  onActivate: () => void;
  /** このペインが移動してきたディレクトリの履歴 (古い順). */
  history: string[];
  /** 履歴の中で現在地に当たる位置. */
  historyIndex: number;
  /** 選んだ (`Enter` またはダブルクリック) ときのハンドラー. 選んだ履歴上の位置も渡す. */
  onSelect: (path: string, index: number) => void;
  /** 通常のペイン表示へ戻る (`Esc`) ハンドラー. */
  onCancel: () => void;
  /** 行を右クリックしたときのハンドラー (パスと, 履歴上の位置と, 画面の座標). 省略した場合は, 何もしない. */
  onContextMenu?: (path: string, index: number, x: number, y: number) => void;
  /** 一覧から外す (`x` で, 削除の印を付けた行) ハンドラー. 履歴上の位置を渡す. 省略した場合は, `x` は何もしない. */
  onRemove?: (indexes: number[]) => void;
  /** `Tab` で, もう一方のペインをアクティブにするハンドラー. */
  onSwitchPane: () => void;
  /** 押されたキーが, この一覧を開くキー (既定は `C-x h l`) かどうか. そのキーで一覧を閉じる (トグル). */
  isToggleKey: (e: KeyboardEvent) => boolean;
  /**
   * 押されたキーが, ほかの一覧を開くキーなら, その一覧へ切り替えて true を返す. 省略した場合は, 切り替えない.
   * 一覧の表示中は全体のキー操作が無効なので, 一覧の側から呼ぶ.
   */
  onOtherListKey?: (e: KeyboardEvent) => boolean;
}

/**
 * ペインの表示を, そのペインのディレクトリ移動履歴の一覧に差し替えるビュー.
 *
 * アクティブな間, ファイル一覧と同様に `j` `k` `↑` `↓` でカーソルを動かし,
 * `Enter` またはダブルクリックで, 隣り合う位置に限らずどこへでも直接移動して
 * 通常のペイン表示に戻ります. `Esc` または一覧を開くキー (既定は `C-x h l`) で, 何もせず
 * 通常のペイン表示に戻ります (トグル). パスは省略せずに表示し, ペインに収まらない長いパスは,
 * 一覧を横にスクロール (スクロールバー, または `←` `→`) して見ます.
 * `/` または `Ctrl-S` で, 入力した文字 (空白で区切った語を全て含むもの) に一覧を絞り込みます. `Enter` で入力を終えて一覧の操作へ
 * 戻り (絞り込みは維持), `Esc` で絞り込みを解除します (絞り込んでいないときの `Esc` は, 一覧を閉じます).
 * `d` で, カーソル位置の行に削除の印 (赤字と取り消し線) を付けて 1 行下へ進み, `u` で印を外して 1 行下へ進みます.
 * `x` で, 印を付けた行を履歴から外します (`onRemove` を渡したとき).
 * `onContextMenu` を渡すと, 行を右クリックしたときに, その行にカーソルを移して知らせる.
 * 絞り込んでも, 選んだときに渡す履歴上の位置は, 絞り込む前の位置です.
 * `Tab` では, もう一方のペインへ移り, この一覧は (アクティブでないまま) 表示され続けます.
 *
 * @param props - コンポーネントのプロパティ.
 * @returns 移動履歴の一覧のReact要素.
 */
export default function HistoryPane({
  paneId,
  isActive,
  onActivate,
  history,
  historyIndex,
  onSelect,
  onCancel,
  onContextMenu,
  onRemove,
  onSwitchPane,
  isToggleKey,
  onOtherListKey,
}: HistoryPaneProps): ReactElement {
  const [rawIndex, setIndex] = useState(0);
  /** 絞り込みの文字. 絞り込みの入力欄を出していないときは null. */
  const [filter, setFilter] = useState<string | null>(null);
  const filterInput = useRef<HTMLInputElement | null>(null);
  /**
   * 削除の印を付けた行のパス (履歴に同じパスは 1 つだけ). 開いている間に, 無いディレクトリが外されて
   * 位置がずれても, 印を付けた項目を外すように, 位置ではなくパスで持つ.
   */
  const [flagged, setFlagged] = useState<ReadonlySet<string>>(new Set());
  const rowsRef = useRef<HTMLUListElement | null>(null);
  /** 表示する行の, 履歴上の位置 (絞り込んでいなければ, 全て). */
  const rows = useMemo(
    () =>
      filter === null
        ? history.map((_, i) => i)
        : filterIndexes(history, filter),
    [history, filter],
  );
  // 履歴が変わってカーソルが範囲外に出ても, 描画時にその場でクランプする.
  // index は, 表示している行の中の位置 (履歴上の位置は rows[index]).
  const index = Math.min(Math.max(rawIndex, 0), Math.max(0, rows.length - 1));

  // 通常のペインと同じく, 画面に映る行の前後だけを描画し, カーソルの行が見えるようにスクロールする.
  const {
    containerRef,
    measureRowRef,
    start,
    end,
    paddingTop,
    paddingBottom,
    scrollToIndex,
  } = useVirtualRows(rows.length);
  const setRowsElement = useCallback(
    (element: HTMLUListElement | null): void => {
      rowsRef.current = element;
      containerRef(element);
    },
    [containerRef],
  );
  useEffect(() => {
    scrollToIndex(index);
  }, [index, scrollToIndex]);

  useEffect(() => {
    if (!isActive) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent): void => {
      // 絞り込みの入力欄での入力は, 入力欄が受け取る (一覧の操作にしない).
      if (e.target instanceof HTMLInputElement) {
        return;
      }
      if (isToggleKey(e)) {
        // 一覧を開くキーをもう一度押したら, 閉じる (トグル)
        e.preventDefault();
        onCancel();
      } else if (onOtherListKey?.(e)) {
        // ほかの一覧を開くキーなら, その一覧に替わる
        e.preventDefault();
      } else if (moveListCursor(e, index, rows.length) !== null) {
        e.preventDefault();
        setIndex(moveListCursor(e, index, rows.length) as number);
      } else if (
        // 長いパスを見るため, 一覧を横にスクロールする.
        // キー操作を受け付けるのはマウントしている間だけなので, 一覧の要素は必ずある
        scrollPathList(rowsRef.current as HTMLUListElement, e.key)
      ) {
        e.preventDefault();
      } else if (e.key === "Enter") {
        e.preventDefault();
        // 絞り込みで 1 件も残っていなければ, 選ぶものがない.
        const at = rows[index];
        if (at !== undefined) {
          onSelect(history[at], at);
        }
      } else if (e.key === "d" || e.key === "u") {
        e.preventDefault();
        const at = rows[index];
        if (at !== undefined) {
          setFlagged((prev) => {
            const next = new Set(prev);
            if (e.key === "d") {
              next.add(history[at]);
            } else {
              next.delete(history[at]);
            }
            return next;
          });
          setIndex(Math.min(rows.length - 1, index + 1));
        }
      } else if (e.key === "x") {
        e.preventDefault();
        const marked = history.flatMap((path, i) =>
          flagged.has(path) ? [i] : [],
        );
        if (marked.length > 0) {
          onRemove?.(marked);
        }
        setFlagged(new Set());
      } else if (e.key === "/" || (e.ctrlKey && e.key === "s")) {
        // 入力欄が出ていれば (Enter で抜けたあと) そこへ戻り, 出ていなければ出す.
        e.preventDefault();
        if (filterInput.current) {
          filterInput.current.focus();
        } else {
          setFilter("");
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (filter === null) {
          onCancel();
        } else {
          setFilter(null);
        }
      } else if (e.key === "Tab") {
        // 全体のキー操作 (ペイン切り替えを含む) は無効になっているので, ここで代わりに行う.
        e.preventDefault();
        onSwitchPane();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isActive,
    history,
    rows,
    flagged,
    filter,
    index,
    onSelect,
    onRemove,
    onCancel,
    onSwitchPane,
    isToggleKey,
    onOtherListKey,
  ]);

  return (
    <div
      role="region"
      aria-label={`${paneId} pane`}
      data-active={isActive}
      className="pane"
      onClick={onActivate}
    >
      {/* 通常のペインのパス入力欄と高さを揃えるための見出し行. */}
      <div className="path-bar bookmark-title">{t("Directory history")}</div>
      {filter !== null && (
        <QuickFilterBar
          value={filter}
          onChange={(value) => {
            setFilter(value);
            setIndex(0);
          }}
          onCancel={() => setFilter(null)}
          onMove={(delta) =>
            setIndex(Math.min(Math.max(0, index + delta), rows.length - 1))
          }
          inputRef={(element) => {
            filterInput.current = element;
          }}
          label={`${paneId} history filter`}
        />
      )}
      <div className="file-list">
        <ul ref={setRowsElement} className="file-rows path-rows">
          {paddingTop > 0 && (
            <li aria-hidden="true" style={{ height: paddingTop }} />
          )}
          {rows.length === 0 && (
            <li className="file-row">
              <span className="col-name">{t("Nothing matches.")}</span>
            </li>
          )}
          {rows.slice(start, end).map((i, k) => {
            const position = start + k;
            return (
              <li
                key={`${i}-${history[i]}`}
                className="file-row"
                data-flagged={flagged.has(history[i])}
                data-cursor={
                  position !== index ? "none" : isActive ? "active" : "inactive"
                }
                aria-current={position === index ? "true" : undefined}
                ref={position === start ? measureRowRef : undefined}
                onClick={() => setIndex(position)}
                onDoubleClick={() => onSelect(history[i], i)}
                onContextMenu={(e) => {
                  if (onContextMenu) {
                    e.preventDefault();
                    setIndex(position);
                    onContextMenu(history[i], i, e.clientX, e.clientY);
                  }
                }}
              >
                <PathItem path={history[i]} isDir />
                {i === historyIndex && (
                  <span className="col-attr">{t("Current")}</span>
                )}
              </li>
            );
          })}
          {paddingBottom > 0 && (
            <li aria-hidden="true" style={{ height: paddingBottom }} />
          )}
        </ul>
      </div>
    </div>
  );
}
