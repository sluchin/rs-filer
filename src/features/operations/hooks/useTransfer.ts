import { useCallback, useLayoutEffect, useRef, useState } from "react";
import loglevel from "loglevel";
import {
  cancelTransfer,
  checkConflicts,
  checkNestedConflicts,
  checkStaleOverwrites,
  copyFilesToClipboard,
  getHomeTrashPath,
  getItemInfo,
  readClipboardFiles,
  runTransfer,
} from "../../../services/tauriApi";
import type { PaneDeps } from "../../explorer/hooks/useFileList";
import type { FileEntry, PaneId, PaneState } from "../../explorer/types";
import type {
  ChoiceOption,
  NestedConflict,
  TaskState,
  TransferKind,
  TransferRequest,
} from "../types";
import { nestedMessage, overwriteMessage } from "../overwriteMessage";
import { formatDate } from "../../../utils/formatters";
import { getBaseName, getParentPath, isSamePath } from "../../../utils/path";
import { t } from "../../../i18n";

/** この機能のロガー. */
const log = loglevel.getLogger("operations");

/** 操作の種類ごとの, 表示に使う動詞. */
const LABELS: Record<TransferKind, string> = {
  copy: "Copy",
  move: "Move",
  delete: "Delete",
};

/**
 * 操作の対象を返します. マークがあればマークしたエントリ, 無ければカーソル位置のエントリです.
 *
 * @param state - ペインの状態.
 * @returns 対象のエントリ. 無い場合は空の配列.
 */
export function targetsOf(state: PaneState): FileEntry[] {
  const marked = state.files.filter((f) => state.marks.includes(f.path));
  if (marked.length > 0) {
    return marked;
  }
  const current = state.files[state.selectedIndex];
  return current ? [current] : [];
}

/**
 * `useTransfer` が使う, ペインの状態と操作, 通知とダイアログを開く関数.
 */
export interface TransferDeps extends PaneDeps {
  /** ペインの状態を更新する関数. */
  updatePane: (pane: PaneId, updater: (prev: PaneState) => PaneState) => void;
  /** 完了などのメッセージを通知する関数. */
  notify: (message: string) => void;
  /** 確認ダイアログを開く関数. */
  openConfirm: (title: string, message: string, onConfirm: () => void) => void;
  /** 入力ダイアログを開く関数. */
  openPrompt: (
    title: string,
    onSubmit: (value: string) => void,
    initialValue?: string,
  ) => void;
  /** 選択肢ダイアログを開く関数 (同名のファイルを 1 件ずつ確認するのに使う). */
  openChoice: (title: string, message: string, choices: ChoiceOption[]) => void;
}

/** 複製の名前に付ける番号 (`名前.~N~`) の上限. */
const MAX_BACKUP_NUMBER = 999;

/** 操作のお知らせに載せる, 元の項目の最大の数 (残りは「ほか N 件」にする). */
const SHOWN_SOURCES = 3;

/**
 * 操作の元と先を, お知らせ (操作ログ) に載せる文字列にします.
 *
 * @param request - 実行した操作.
 * @returns `(元: a, b ほか 2 件 → 先: /dest)` の形. 先が無い操作 (削除) では, 元だけ.
 */
export function describeTransfer(request: TransferRequest): string {
  const shown = request.sources.slice(0, SHOWN_SOURCES).join(", ");
  const rest = request.sources.length - SHOWN_SOURCES;
  const sources =
    rest > 0
      ? t("{shown} and {rest} more", { shown, rest: String(rest) })
      : shown;
  const dest = request.dest_dir
    ? t(" → to: {dir}", { dir: request.dest_dir })
    : "";
  return t("(from: {sources}{dest})", { sources, dest });
}

/**
 * 上書きになる対象 (送り先に同じ名前があるもの) の, 元と先の更新日時を文にします.
 *
 * 更新日時を読めない対象は, 含めません. 操作の前 (送り先がまだ上書きされていないとき) に呼びます.
 *
 * @param request - 上書きを承諾済みのコピー・移動の依頼.
 * @returns `(上書き: a.txt 元 ... / 先 ...)` の形. 上書きが無い (または読めない) ときは空文字列.
 */
export async function describeOverwrites(
  request: TransferRequest,
): Promise<string> {
  const destDir = request.dest_dir;
  if (!request.overwrite || !destDir) {
    return "";
  }
  const sep = destDir.includes("\\") && !destDir.includes("/") ? "\\" : "/";
  const parts: string[] = [];
  for (const source of request.sources.slice(0, SHOWN_SOURCES)) {
    const name = getBaseName(source);
    try {
      const [from, to] = await Promise.all([
        getItemInfo(source),
        getItemInfo(`${destDir.replace(/[\\/]$/, "")}${sep}${name}`),
      ]);
      parts.push(
        t("{name} from {from} / to {to}", {
          name,
          from: formatDate(from.modified),
          to: formatDate(to.modified),
        }),
      );
    } catch {
      // 送り先が無い, または読めない対象は, 更新日時を出さない
    }
  }
  return parts.length > 0
    ? t(" (overwrite: {parts})", { parts: parts.join(", ") })
    : "";
}

/**
 * コピー・移動・削除を, 進捗の表示と中断に対応して実行するフック.
 *
 * @param deps - ペインの状態と操作, 通知とダイアログを開く関数.
 * @returns 実行中の操作の状態と, 各操作を開始・中断するハンドラー.
 */
export function useTransfer({
  activePane,
  leftPane,
  rightPane,
  updatePane,
  loadDirectory,
  setError,
  notify,
  openConfirm,
  openPrompt,
  openChoice,
}: TransferDeps) {
  const [running, setTask] = useState<Omit<TaskState, "cancelling"> | null>(
    null,
  );
  const [cancelling, setCancelling] = useState(false);
  const [background, setBackground] = useState(false);
  const source = activePane === "left" ? leftPane : rightPane;
  const dest = activePane === "left" ? rightPane : leftPane;

  /** 最後に描画したときの左右のペインの状態 (操作が終わった時点で, 各ペインが開いているディレクトリを知るため). */
  const latestPanes = useRef<Record<PaneId, PaneState>>({
    left: leftPane,
    right: rightPane,
  });
  useLayoutEffect(() => {
    latestPanes.current = { left: leftPane, right: rightPane };
  });

  /** ゴミ箱に移せなかったときの確認を出す関数 ({@link run} から呼ぶ. 後で定義するので ref にする). */
  const offerFallback =
    useRef<(request: TransferRequest, reason: string) => Promise<boolean>>(
      null,
    );

  /**
   * 操作を実行し, 終わったら対象のマークを解除して, 変更のあったディレクトリを開いているペインを再読み込みします.
   * 途中で失敗しても, 処理済みの分を反映するため再読み込みします.
   *
   * 再読み込みするのは, 操作が終わった時点で, 変わったディレクトリ (コピーは送り先, 移動と削除は移動元と送り先) を
   * 開いているペインです (バックグラウンドで
   * 実行している間に, 別のディレクトリへ移ったペインは, そのままにする).
   */
  const run = useCallback(
    async (request: TransferRequest): Promise<void> => {
      const label = t(LABELS[request.kind]);
      if (running !== null) {
        setError(
          t(
            "Another copy, move or delete is running. Run it after that finishes.",
          ),
        );
        return;
      }
      const srcPane = activePane;
      // コピーは移動元を変えないので, 送り先だけを読み直す (移動元が大きいディレクトリでも, 待たせないため).
      const changedDirs =
        request.kind === "copy"
          ? [request.dest_dir]
          : [source.currentPath, request.dest_dir];
      const changed = changedDirs.filter(
        (p): p is string => p !== null && p !== undefined,
      );
      setCancelling(false);
      setBackground(false);
      setTask({ kind: request.kind, done: 0, total: 0, current: "" });
      let failure: string | null = null;
      try {
        setError(null);
        const overwrites = await describeOverwrites(request);
        const summary = await runTransfer(request, (progress) =>
          setTask((task) => (task ? { ...task, ...progress } : task)),
        );
        const count = request.sources.length;
        const where = describeTransfer(request);
        const movedHome =
          request.home_trash && !summary.cancelled
            ? await getHomeTrashPath()
            : null;
        notify(
          movedHome !== null
            ? t("Moved {n} items to the home trash: {dir} {where}", {
                n: String(summary.processed),
                dir: movedHome,
                where,
              })
            : summary.cancelled
              ? t("{verb} cancelled ({done}/{total} items processed) {where}", {
                  verb: label,
                  done: String(summary.processed),
                  total: String(count),
                  where,
                })
              : t("{verb} done: {n} items {where}{overwrites}", {
                  verb: label,
                  n: String(summary.processed),
                  where,
                  overwrites,
                }),
        );
      } catch (e) {
        log.error(
          `${LABELS[request.kind]} failed: sources=${JSON.stringify(request.sources)} dest=${request.dest_dir ?? ""}`,
          e,
        );
        failure = String(e);
      }
      setTask(null);
      updatePane(srcPane, (p) => ({
        ...p,
        marks: p.marks.filter((m) => !request.sources.includes(m)),
        flags: p.flags.filter((m) => !request.sources.includes(m)),
      }));
      for (const pane of ["left", "right"] as const) {
        const { currentPath, historyIndex } = latestPanes.current[pane];
        if (changed.some((p) => isSamePath(p, currentPath))) {
          await loadDirectory(pane, currentPath, {
            keepCursor: true,
            historyIndex,
          });
        }
      }
      // 再読み込みでエラー表示が消えるため, 失敗した場合は最後に表示し直す.
      if (
        failure !== null &&
        (await offerFallback.current?.(request, failure)) !== true
      ) {
        setError(failure);
      }
    },
    [
      running,
      activePane,
      source.currentPath,
      setError,
      notify,
      updatePane,
      loadDirectory,
    ],
  );

  /** 最後に描画したときの {@link run}. 確認に答えたときに, その時点の状態で実行するために使う. */
  const latestRun = useRef(run);

  useLayoutEffect(() => {
    latestRun.current = run;
    offerFallback.current = async (request, reason) => {
      if (
        request.kind !== "delete" ||
        request.permanent ||
        request.home_trash
      ) {
        return false;
      }
      // 失敗した対象より前は移し終えているので, 残りだけを対象にする
      const failed = request.sources.findIndex((source) =>
        reason.startsWith(`trash: ${source}: `),
      );
      if (failed < 0) {
        return false;
      }
      const sources = request.sources.slice(failed);
      let dir: string;
      try {
        dir = await getHomeTrashPath();
      } catch (e) {
        log.error("home trash is not available", e);
        return false;
      }
      openChoice(
        t("Cannot use the trash"),
        t("The trash cannot be used. {n} items will be moved to {dir}.", {
          n: String(sources.length),
          dir,
        }),
        [
          {
            key: "y",
            label: "OK",
            run: () =>
              void latestRun.current({ ...request, sources, home_trash: true }),
          },
          { key: "n", label: t("Cancel"), run: () => {} },
        ],
      );
      return true;
    };
  });

  /**
   * 同名のディレクトリを統合する場合に, 中にある同名のファイルを 1 件ずつ確認してから実行します.
   *
   * 各ファイルについて, `y` (はい: 上書き), `n` (いいえ: そのファイルは上書きせず, 移動元に残す),
   * `a` (全て上書き: 残りは確認せずに上書き) を選びます. `Esc` で全体を取りやめます (何も実行しません).
   * 同名のファイルが無ければ, そのまま実行します.
   *
   * @param request - 上書きを承諾済みの依頼.
   * @param label - 表示に使う動詞 (コピー・移動).
   */
  const runWithNestedConfirm = useCallback(
    async (request: TransferRequest, label: string): Promise<void> => {
      let nested: NestedConflict[];
      try {
        setError(null);
        // ここに来るのは, 送り先のあるコピーと移動だけ
        nested = await checkNestedConflicts(
          request.sources,
          request.dest_dir as string,
        );
      } catch (e) {
        setError(String(e));
        return;
      }
      if (nested.length === 0) {
        await run(request);
        return;
      }
      const skip: string[] = [];
      const ask = (index: number): void => {
        if (index >= nested.length) {
          void run({ ...request, skip });
          return;
        }
        const item = nested[index];
        openChoice(
          t("Overwrite for {verb}", { verb: label }),
          nestedMessage(
            item.label,
            index + 1,
            nested.length,
            item.stale === true,
          ),
          [
            { key: "y", label: t("Yes"), run: () => ask(index + 1) },
            {
              key: "n",
              label: t("No"),
              run: () => {
                skip.push(item.source);
                ask(index + 1);
              },
            },
            {
              key: "a",
              label: t("Overwrite all"),
              run: () => void run({ ...request, skip }),
            },
          ],
        );
      };
      ask(0);
    },
    [setError, openChoice, run],
  );

  /**
   * 1 件の項目を, 新しい名前を尋ねてから, 今のディレクトリへコピーします (名前を付けてコピー).
   *
   * @param items - コピーする項目 (絶対パスと名前). 1 件でなければエラーを表示する.
   * @param destDir - コピー先のディレクトリ. 省略した場合は, 今のディレクトリ.
   */
  const promptCopyAs = useCallback(
    (
      items: { path: string; name: string }[],
      destDir: string = source.currentPath,
    ): void => {
      if (items.length !== 1) {
        setError(t("Copy only one item."));
        return;
      }
      const [item] = items;
      openPrompt(
        t("Copy with a new name"),
        (newName: string) => {
          run({
            kind: "copy",
            sources: [item.path],
            dest_dir: destDir,
            overwrite: false,
            permanent: false,
            dest_name: newName,
          });
        },
        item.name,
      );
    },
    [source.currentPath, setError, openPrompt, run],
  );

  /**
   * 対象を指定したディレクトリへコピー・移動します. 同名のものがあれば上書きを確認します.
   *
   * @param kind - コピーか移動か.
   * @param sources - 対象の絶対パス.
   * @param destDir - 送り先のディレクトリ.
   * @param alwaysConfirm - true の場合は, 同名のものが無くても実行前に確認する.
   */
  const placeInto = useCallback(
    async (
      kind: "copy" | "move",
      sources: string[],
      destDir: string,
      alwaysConfirm: boolean,
    ): Promise<void> => {
      let conflicts: string[];
      let stale: string[] = [];
      try {
        setError(null);
        conflicts = await checkConflicts(sources, destDir);
        if (conflicts.length > 0) {
          stale = await checkStaleOverwrites(sources, destDir);
        }
      } catch (e) {
        setError(String(e));
        return;
      }
      const request: TransferRequest = {
        kind,
        sources,
        dest_dir: destDir,
        overwrite: conflicts.length > 0,
        permanent: false,
      };
      const label = t(LABELS[kind]);
      if (conflicts.length > 0) {
        openConfirm(
          t("Overwrite for {verb}", { verb: label }),
          overwriteMessage(label, conflicts, stale),
          () => runWithNestedConfirm(request, label),
        );
      } else if (alwaysConfirm) {
        openConfirm(
          label,
          t('{verb} {n} items to "{dir}"? (y/n)', {
            verb: label,
            n: String(sources.length),
            dir: destDir,
          }),
          () => run(request),
        );
      } else {
        await run(request);
      }
    },
    [setError, openConfirm, run, runWithNestedConfirm],
  );

  /**
   * 対象を対向ペインへコピー・移動します. 同名のものがあれば上書きを確認します.
   *
   * @param kind - コピーか移動か.
   * @param alwaysConfirm - true の場合は, 同名のものが無くても実行前に確認する.
   */
  const startPlace = useCallback(
    async (kind: "copy" | "move", alwaysConfirm: boolean): Promise<void> => {
      const files = targetsOf(source);
      if (files.length === 0) {
        setError(t("No item is selected."));
        return;
      }
      if (source.currentPath === dest.currentPath) {
        // 同じディレクトリの場合, コピーなら名前をつけてコピー, 移動はエラー.
        if (kind === "copy") {
          promptCopyAs(files);
        } else {
          setError(
            t(
              "The opposite pane has the same directory. Open a different directory.",
            ),
          );
        }
        return;
      }
      await placeInto(
        kind,
        files.map((f) => f.path),
        dest.currentPath,
        alwaysConfirm,
      );
    },
    [source, dest.currentPath, setError, promptCopyAs, placeInto],
  );

  /**
   * 削除の確認を出し, 承諾されたら削除を実行します.
   *
   * @param items - 削除する項目 (絶対パスと名前).
   * @param permanent - true の場合は完全に削除し, false の場合はゴミ箱へ移動する.
   * @param onDone - 削除の処理が終わったときに呼ぶ関数 (省略可).
   */
  const confirmDelete = useCallback(
    (
      items: { path: string; name: string }[],
      permanent: boolean,
      onDone?: () => void,
    ): void => {
      const what =
        items.length === 1
          ? t('"{name}"', { name: items[0].name })
          : t("{n} items", { n: String(items.length) });
      openConfirm(
        permanent ? t("Delete permanently") : t("Move to the trash"),
        permanent
          ? t("Permanently delete {what}? This cannot be undone. (y/n)", {
              what,
            })
          : t("Move {what} to the trash? (y/n)", { what }),
        async () => {
          await run({
            kind: "delete",
            sources: items.map((f) => f.path),
            dest_dir: null,
            overwrite: false,
            permanent,
          });
          onDone?.();
        },
      );
    },
    [openConfirm, run],
  );

  /**
   * アクティブなペインの対象 (マーク,無ければカーソル位置) を, 確認のうえ削除します.
   *
   * @param permanent - true の場合は完全に削除し, false の場合はゴミ箱へ移動する.
   */
  const startDelete = useCallback(
    (permanent: boolean): void => {
      const files = targetsOf(source);
      if (files.length === 0) {
        setError(t("No item is selected."));
        return;
      }
      confirmDelete(
        files.map((f) => ({ path: f.path, name: f.name })),
        permanent,
      );
    },
    [source, setError, confirmDelete],
  );

  /**
   * 削除の印を付けた項目を, 確認のうえゴミ箱へ移動します (Emacs の Dired の `x`. `dired-do-flagged-delete`).
   * 印が無ければ知らせるだけです.
   */
  const startDeleteFlagged = useCallback((): void => {
    const files = source.files.filter((f) => source.flags.includes(f.path));
    if (files.length === 0) {
      notify(t("No items are flagged for deletion (flag with d)"));
      return;
    }
    confirmDelete(
      files.map((f) => ({ path: f.path, name: f.name })),
      false,
    );
  }, [source, notify, confirmDelete]);

  /**
   * 指定した項目を, 確認のうえ削除します (ツリー表示用). 削除したら (失敗しても), 呼び出し側 (ツリー) へ知らせます.
   *
   * @param items - 削除する項目 (絶対パスと名前).
   * @param permanent - true の場合は完全に削除し, false の場合はゴミ箱へ移動する.
   * @param onDone - 削除の処理が終わったときに呼ぶ関数.
   */
  const startDeletePaths = useCallback(
    (
      items: { path: string; name: string }[],
      permanent: boolean,
      onDone: () => void,
    ): void => confirmDelete(items, permanent, onDone),
    [confirmDelete],
  );
  /** 実行中の操作を中断します. */
  const cancel = useCallback((): void => {
    setCancelling(true);
    cancelTransfer().catch((e) => log.warn("Failed to request the abort:", e));
  }, []);

  /** 進捗ダイアログを隠して, 処理をバックグラウンドで続けます. */
  const sendToBackground = useCallback((): void => setBackground(true), []);

  /**
   * クリップボードへファイルを入れます.
   *
   * @param cut - 切り取りの場合は true.
   */
  const toClipboard = useCallback(
    (cut: boolean): void => {
      const files = targetsOf(source);
      if (files.length === 0) {
        setError(t("No item is selected."));
        return;
      }
      const paths = files.map((f) => f.path);
      copyFilesToClipboard(paths, cut)
        .then(() => {
          const n = String(files.length);
          notify(
            cut ? t("Cut {n} items", { n }) : t("Copied {n} items", { n }),
          );
        })
        .catch((e) => setError(String(e)));
    },
    [source, setError, notify],
  );

  /** クリップボードからファイルを貼り付けます (切り取ったものは移動します). */
  const pasteFromClipboard = useCallback(async (): Promise<void> => {
    let clipboardFiles: string[];
    let cut: boolean;
    try {
      ({ paths: clipboardFiles, cut } = await readClipboardFiles());
    } catch (e) {
      setError(String(e));
      return;
    }

    if (clipboardFiles.length === 0) {
      setError(t("The clipboard is empty."));
      return;
    }

    // 全ファイルの親ディレクトリが, 今のディレクトリかチェック (Windows の `\` 区切りのパスも比べる).
    const sameDir = clipboardFiles.every((p) => {
      const parent = getParentPath(p);
      return parent !== null && isSamePath(parent, source.currentPath);
    });

    if (sameDir && cut) {
      notify(t("The items are already in this directory."));
    } else if (sameDir) {
      // 同一ディレクトリの場合, 別名でコピーを作成.
      promptCopyAs(
        clipboardFiles.map((p) => ({ path: p, name: getBaseName(p) })),
      );
    } else {
      // 別ディレクトリからの貼り付けは, 通常のコピー (切り取りは移動).
      await placeInto(
        cut ? "move" : "copy",
        clipboardFiles,
        source.currentPath,
        false,
      );
    }
  }, [source.currentPath, setError, notify, promptCopyAs, placeInto]);

  /**
   * 1 件の項目を, 同じ名前に `~` を付けた名前 (Emacs のバックアップファイルと同じ) で, 指定したディレクトリへコピーします.
   * その名前が既にあれば, `名前.~1~`, `名前.~2~` と番号を進めて, 空いている名前にします.
   *
   * @param items - コピーする項目 (絶対パスと名前). 1 件でなければエラーを表示する.
   * @param destDir - コピー先のディレクトリ.
   */
  const backupCopy = useCallback(
    async (
      items: { path: string; name: string }[],
      destDir: string,
    ): Promise<void> => {
      if (items.length !== 1) {
        setError(t("Copy only one item."));
        return;
      }
      const [item] = items;
      try {
        let newName = `${item.name}~`;
        for (let n = 1; n <= MAX_BACKUP_NUMBER; n++) {
          if (
            (await checkConflicts([item.path], destDir, newName)).length === 0
          ) {
            break;
          }
          newName = `${item.name}.~${n}~`;
        }
        run({
          kind: "copy",
          sources: [item.path],
          dest_dir: destDir,
          overwrite: false,
          permanent: false,
          dest_name: newName,
        });
      } catch (e) {
        setError(String(e));
      }
    },
    [setError, run],
  );

  /** 選択した 1 件を, 同じディレクトリの中へ, 自動で付けた名前 (`名前~`) でコピーします. */
  const duplicateFile = useCallback((): void => {
    const files = targetsOf(source);
    if (files.length === 0) {
      setError(t("No item is selected."));
      return;
    }
    void backupCopy(files, source.currentPath);
  }, [source, setError, backupCopy]);

  /**
   * 指定した項目を, 同じディレクトリの中へ, 自動で付けた名前 (`名前~`) でコピーします (右クリックのメニューの「複製」).
   * ツリー表示の, 今のディレクトリの外の行でも, その項目のあるディレクトリへコピーします.
   *
   * @param item - コピーする項目 (絶対パスと名前).
   */
  const duplicatePath = useCallback(
    (item: { path: string; name: string }): void => {
      void backupCopy([item], getParentPath(item.path) ?? source.currentPath);
    },
    [source.currentPath, backupCopy],
  );

  return {
    task: running && { ...running, cancelling },
    startCopy: (alwaysConfirm: boolean) => startPlace("copy", alwaysConfirm),
    startMove: (alwaysConfirm: boolean) => startPlace("move", alwaysConfirm),
    startDelete,
    startDeleteFlagged,
    startDeletePaths,
    copyToClipboard: () => toClipboard(false),
    cutToClipboard: () => toClipboard(true),
    pasteFromClipboard,
    placeInto,
    duplicateFile,
    duplicatePath,
    background,
    sendToBackground,
    cancel,
  };
}
