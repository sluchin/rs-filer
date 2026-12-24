import { useEffect, useRef } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import dragIcon from "../../../src-tauri/icons/32x32.png?inline";
import type { PaneId, PaneState } from "../explorer/types";
import { getParentPath, isSamePath } from "../../utils/path";
import log from "loglevel";

/** この距離 (px) より動かしたら, クリックではなくドラッグにする. */
const DRAG_THRESHOLD = 6;

/** {@link useFileDrag} の引数. */
export interface FileDragDeps {
  /** ペインの状態 (マークしたものをまとめてドラッグする). */
  panes: Record<PaneId, PaneState>;
  /** ファイルをディレクトリへドロップしたときのハンドラー. */
  onDrop: (sources: string[], destDir: string) => void;
}

/**
 * ドロップ先のディレクトリと, その場所を示す要素を返します.
 * ディレクトリの行はそのディレクトリ, `..` の行は親, ほかはペインが開いているディレクトリです.
 *
 * @param x - 画面の中の横の位置 (CSS の px).
 * @param y - 画面の中の縦の位置 (CSS の px).
 * @returns ドロップ先. ファイル一覧の外なら null.
 */
function dropTargetAt(
  x: number,
  y: number,
): { dir: string; element: HTMLElement } | null {
  const under = document.elementFromPoint(x, y);
  const pane = under?.closest<HTMLElement>("[data-pane-id]");
  if (!under || !pane) {
    return null;
  }
  const current = pane.dataset.dir as string;
  const row = under.closest<HTMLElement>(".file-row");
  if (row?.dataset.isDir === "true") {
    return { dir: row.dataset.path as string, element: row };
  }
  if (row?.dataset.parent === "true") {
    return { dir: getParentPath(current) ?? current, element: row };
  }
  return { dir: current, element: pane };
}

/**
 * ファイル一覧の行のドラッグと, ドロップを扱うフック.
 *
 * 行をドラッグすると, OS のドラッグを始めるので, ほかのアプリへも渡せます (コピーだけを許す).
 * ドロップは, このアプリからのものも, ほかのアプリからのものも, 同じように受け取ります.
 *
 * @param deps - ペインの状態と, ドロップのハンドラー.
 */
export function useFileDrag(deps: FileDragDeps): void {
  const latest = useRef(deps);
  useEffect(() => {
    latest.current = deps;
  });

  useEffect(() => {
    let cancel = (): void => {};
    const press = (down: MouseEvent): void => {
      const row = (down.target as Element).closest<HTMLElement>(
        ".file-row[data-path]",
      );
      const pane = row?.closest<HTMLElement>("[data-pane-id]");
      if (down.button !== 0 || !row || !pane) {
        return;
      }
      const move = (e: MouseEvent): void => {
        const distance = Math.hypot(
          e.clientX - down.clientX,
          e.clientY - down.clientY,
        );
        if (distance < DRAG_THRESHOLD) {
          return;
        }
        cancel();
        const path = row.dataset.path as string;
        const state = latest.current.panes[pane.dataset.paneId as PaneId];
        // マークした行をつかんだら, マークしたものすべてを運ぶ
        const paths = state.marks.includes(path)
          ? state.files
              .filter((f) => state.marks.includes(f.path))
              .map((f) => f.path)
          : [path];
        startDrag({ item: paths, icon: dragIcon, mode: "copy" }).catch(
          (error) => log.error("Failed to start dragging", error),
        );
      };
      cancel = (): void => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", cancel);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", cancel);
    };
    window.addEventListener("mousedown", press);
    return () => {
      cancel();
      window.removeEventListener("mousedown", press);
    };
  }, []);

  useEffect(() => {
    let marked: HTMLElement | null = null;
    const mark = (element: HTMLElement | null): void => {
      marked?.removeAttribute("data-drop-target");
      element?.setAttribute("data-drop-target", "true");
      marked = element;
    };
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "leave") {
        mark(null);
        return;
      }
      // 型は物理座標だが, 物理座標で届くのは Windows だけ
      const scale = navigator.userAgent.includes("Windows")
        ? window.devicePixelRatio
        : 1;
      const target = dropTargetAt(
        payload.position.x / scale,
        payload.position.y / scale,
      );
      if (payload.type !== "drop") {
        mark(target?.element ?? null);
        return;
      }
      mark(null);
      if (!target) {
        return;
      }
      // 今ある場所への (動かし間違いの) ドロップは, 何もしない
      const sources = payload.paths.filter((path) => {
        const parent = getParentPath(path);
        return (
          !isSamePath(path, target.dir) &&
          !(parent !== null && isSamePath(parent, target.dir))
        );
      });
      if (sources.length > 0) {
        latest.current.onDrop(sources, target.dir);
      }
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);
}
