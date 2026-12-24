import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileEntry, PaneState } from "@/features/explorer/types";
import {
  describeOverwrites,
  describeTransfer,
  useTransfer,
} from "@/features/operations/hooks/useTransfer";
import {
  checkConflicts,
  checkNestedConflicts,
  checkStaleOverwrites,
  copyFilesToClipboard,
  getHomeTrashPath,
  getItemInfo,
  readClipboardFiles,
  runTransfer,
} from "@/services/tauriApi";

vi.mock("@/services/tauriApi", () => ({
  cancelTransfer: vi.fn(),
  checkConflicts: vi.fn(),
  checkNestedConflicts: vi.fn(),
  checkStaleOverwrites: vi.fn(),
  copyFilesToClipboard: vi.fn(),
  getHomeTrashPath: vi.fn(),
  getItemInfo: vi.fn(),
  readClipboardFiles: vi.fn(),
  runTransfer: vi.fn(),
}));

const entry = (name: string, dir = "/src"): FileEntry => ({
  name,
  path: `${dir}/${name}`,
  is_dir: false,
  size: 0,
  modified: null,
  readonly: false,
  hidden: false,
});

/** ペインの状態を作る. */
const pane = (
  currentPath: string,
  files: FileEntry[] = [],
  marks: string[] = [],
  flags: string[] = [],
): PaneState => ({
  currentPath,
  files,
  allFiles: files,
  selectedIndex: 0,
  marks,
  flags,
  showHidden: false,
  showDetails: true,
  sort: { key: "name", desc: false },
  filter: null,
  search: null,
  history: [],
  historyIndex: -1,
});

/** 左ペインをアクティブにして, フックを描画する. */
function renderTransfer(left: PaneState, right: PaneState) {
  const deps = {
    updatePane: vi.fn(),
    loadDirectory: vi.fn(() => Promise.resolve()),
    setError: vi.fn(),
    notify: vi.fn(),
    openConfirm: vi.fn(),
    openPrompt: vi.fn(),
    openChoice: vi.fn(),
  };
  const { result } = renderHook(() =>
    useTransfer({
      activePane: "left",
      leftPane: left,
      rightPane: right,
      ...deps,
    }),
  );
  return { result, ...deps };
}

const SUMMARY = { processed: 1, cancelled: false };

describe("useTransfer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(runTransfer).mockResolvedValue(SUMMARY);
    vi.mocked(checkConflicts).mockResolvedValue([]);
    vi.mocked(checkNestedConflicts).mockResolvedValue([]);
    vi.mocked(checkStaleOverwrites).mockResolvedValue([]);
  });

  describe("ゴミ箱に移せないとき", () => {
    const files = [entry("a.txt"), entry("b.txt")];

    /** 2 件を削除して, 2 件目でゴミ箱への移動が失敗した状態にする. */
    async function failToTrash() {
      vi.mocked(getHomeTrashPath).mockResolvedValue("/home/u/Trash");
      vi.mocked(runTransfer).mockRejectedValueOnce(
        "trash: /src/b.txt: not supported",
      );
      const rendered = renderTransfer(
        pane("/src", files, ["/src/a.txt", "/src/b.txt"]),
        pane("/dest"),
      );
      act(() => rendered.result.current.startDelete(false));
      await act(async () => rendered.openConfirm.mock.calls[0][2]());
      return rendered;
    }

    /** 確認の選択肢を選ぶ. */
    async function choose(
      openChoice: ReturnType<typeof renderTransfer>["openChoice"],
      key: string,
    ) {
      const choices = openChoice.mock.calls[0][2] as {
        key: string;
        run: () => void;
      }[];
      await act(async () => choices.find((c) => c.key === key)?.run());
    }

    it("正常系: 残りの件数と移動先を表示し, Cancel なら何もしないこと", async () => {
      const { openChoice, setError } = await failToTrash();

      expect(openChoice).toHaveBeenCalledWith(
        "ゴミ箱を使えません",
        "ゴミ箱を使えません. 1 件を /home/u/Trash へ移動します.",
        expect.any(Array),
      );
      expect(setError).not.toHaveBeenCalledWith(expect.any(String));
      await choose(openChoice, "n");
      expect(runTransfer).toHaveBeenCalledTimes(1);
    });

    it("正常系: OK なら移し, 移したことと移動先を知らせること", async () => {
      const { openChoice, notify } = await failToTrash();

      await choose(openChoice, "y");

      expect(runTransfer).toHaveBeenLastCalledWith(
        expect.objectContaining({
          sources: ["/src/b.txt"],
          home_trash: true,
        }),
        expect.any(Function),
      );
      expect(notify).toHaveBeenLastCalledWith(
        expect.stringContaining(
          "1 件をホームのゴミ箱へ移動しました: /home/u/Trash",
        ),
      );
    });

    it("異常系: ホームのゴミ箱が分からなければ, 失敗を表示すること", async () => {
      vi.mocked(getHomeTrashPath).mockRejectedValueOnce("no home");
      vi.mocked(runTransfer).mockRejectedValueOnce("trash: /src/a.txt: x");
      const { result, openConfirm, openChoice, setError } = renderTransfer(
        pane("/src", files),
        pane("/dest"),
      );

      act(() => result.current.startDelete(false));
      await act(async () => openConfirm.mock.calls[0][2]());

      expect(openChoice).not.toHaveBeenCalled();
      expect(setError).toHaveBeenLastCalledWith("trash: /src/a.txt: x");
    });

    it("異常系: ゴミ箱以外の失敗は, そのまま表示すること", async () => {
      vi.mocked(runTransfer).mockRejectedValueOnce("Path does not exist: /x");
      const { result, openConfirm, openChoice, setError } = renderTransfer(
        pane("/src", files),
        pane("/dest"),
      );

      act(() => result.current.startDelete(false));
      await act(async () => openConfirm.mock.calls[0][2]());

      expect(openChoice).not.toHaveBeenCalled();
      expect(setError).toHaveBeenLastCalledWith("Path does not exist: /x");
    });
  });

  describe("startCopy (同じディレクトリ)", () => {
    it("正常系: 対向ペインが同じディレクトリなら, 名前を聞いて, その名前でコピーすること", async () => {
      const file = entry("a.txt");
      const { result, openPrompt } = renderTransfer(
        pane("/src", [file]),
        pane("/src"),
      );

      await act(() => result.current.startCopy(false));

      expect(openPrompt).toHaveBeenCalledWith(
        "名前を付けてコピー",
        expect.any(Function),
        "a.txt",
      );
      await act(async () => openPrompt.mock.calls[0][1]("b.txt"));
      expect(runTransfer).toHaveBeenCalledWith(
        {
          kind: "copy",
          sources: ["/src/a.txt"],
          dest_dir: "/src",
          overwrite: false,
          permanent: false,
          dest_name: "b.txt",
        },
        expect.any(Function),
      );
    });

    it("異常系: 対向ペインが同じディレクトリで, 2 件以上なら, エラーにすること", async () => {
      const files = [entry("a.txt"), entry("b.txt")];
      const { result, setError, openPrompt } = renderTransfer(
        pane("/src", files, ["/src/a.txt", "/src/b.txt"]),
        pane("/src"),
      );

      await act(() => result.current.startCopy(false));

      expect(setError).toHaveBeenCalledWith("1 件だけコピーしてください.");
      expect(openPrompt).not.toHaveBeenCalled();
    });
  });

  describe("copyToClipboard", () => {
    it("正常系: 対象のパスをクリップボードへコピーし, 件数を知らせること", async () => {
      vi.mocked(copyFilesToClipboard).mockResolvedValue();
      const files = [entry("a.txt"), entry("b.txt")];
      const { result, notify } = renderTransfer(
        pane("/src", files, ["/src/a.txt", "/src/b.txt"]),
        pane("/dst"),
      );

      act(() => result.current.copyToClipboard());

      expect(copyFilesToClipboard).toHaveBeenCalledWith(
        ["/src/a.txt", "/src/b.txt"],
        false,
      );
      await waitFor(() =>
        expect(notify).toHaveBeenCalledWith("2 件をコピーしました"),
      );
    });

    it("異常系: コピーに失敗したら, エラーを表示すること", async () => {
      vi.mocked(copyFilesToClipboard).mockRejectedValue("no clipboard");
      const { result, setError } = renderTransfer(
        pane("/src", [entry("a.txt")]),
        pane("/dst"),
      );

      act(() => result.current.copyToClipboard());

      await waitFor(() =>
        expect(setError).toHaveBeenCalledWith("no clipboard"),
      );
    });

    it("境界: 対象が無ければ, エラーにして, コピーしないこと", () => {
      const { result, setError } = renderTransfer(pane("/src"), pane("/dst"));

      act(() => result.current.copyToClipboard());

      expect(setError).toHaveBeenCalledWith("対象の項目が選択されていません.");
      expect(copyFilesToClipboard).not.toHaveBeenCalled();
    });
  });

  describe("cutToClipboard", () => {
    it("正常系: 切り取りとして入れ, 件数を知らせること", async () => {
      vi.mocked(copyFilesToClipboard).mockResolvedValue();
      const { result, notify } = renderTransfer(
        pane("/src", [entry("a.txt")]),
        pane("/dst"),
      );

      act(() => result.current.cutToClipboard());

      expect(copyFilesToClipboard).toHaveBeenCalledWith(["/src/a.txt"], true);
      await waitFor(() =>
        expect(notify).toHaveBeenCalledWith("1 件を切り取りました"),
      );
    });
  });

  describe("pasteFromClipboard", () => {
    it("正常系: 切り取ったものは, 移動すること", async () => {
      vi.mocked(readClipboardFiles).mockResolvedValue({
        paths: ["/other/a.txt"],
        cut: true,
      });
      const { result } = renderTransfer(pane("/src"), pane("/dst"));

      await act(() => result.current.pasteFromClipboard());

      expect(runTransfer).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "move", dest_dir: "/src" }),
        expect.any(Function),
      );
    });

    it("境界: 切り取った場所へ貼り付けると, 知らせるだけであること", async () => {
      vi.mocked(readClipboardFiles).mockResolvedValue({
        paths: ["/src/a.txt"],
        cut: true,
      });
      const { result, notify, openPrompt } = renderTransfer(
        pane("/src"),
        pane("/dst"),
      );

      await act(() => result.current.pasteFromClipboard());

      expect(notify).toHaveBeenCalledWith("このディレクトリにあるものです.");
      expect(openPrompt).not.toHaveBeenCalled();
      expect(runTransfer).not.toHaveBeenCalled();
    });

    it("異常系: クリップボードが空なら, エラーにすること", async () => {
      vi.mocked(readClipboardFiles).mockResolvedValue({
        paths: [],
        cut: false,
      });
      const { result, setError } = renderTransfer(pane("/src"), pane("/dst"));

      await act(() => result.current.pasteFromClipboard());

      expect(setError).toHaveBeenCalledWith("クリップボードが空です.");
    });

    it("異常系: 今のディレクトリのファイルが 2 件以上なら, エラーにすること", async () => {
      vi.mocked(readClipboardFiles).mockResolvedValue({
        paths: ["/src/a.txt", "/src/b.txt"],
        cut: false,
      });
      const { result, setError, openPrompt } = renderTransfer(
        pane("/src"),
        pane("/dst"),
      );

      await act(() => result.current.pasteFromClipboard());

      expect(setError).toHaveBeenCalledWith("1 件だけコピーしてください.");
      expect(openPrompt).not.toHaveBeenCalled();
    });

    it("異常系: クリップボードを読めなければ, エラーを表示すること", async () => {
      vi.mocked(readClipboardFiles).mockRejectedValue("read failed");
      const { result, setError } = renderTransfer(pane("/src"), pane("/dst"));

      await act(() => result.current.pasteFromClipboard());

      expect(setError).toHaveBeenCalledWith("read failed");
      expect(runTransfer).not.toHaveBeenCalled();
    });

    it("異常系: 同名の確認に失敗したら, エラーを表示し, コピーしないこと", async () => {
      vi.mocked(readClipboardFiles).mockResolvedValue({
        paths: ["/other/a.txt"],
        cut: false,
      });
      vi.mocked(checkConflicts).mockRejectedValue("check failed");
      const { result, setError } = renderTransfer(pane("/src"), pane("/dst"));

      await act(() => result.current.pasteFromClipboard());

      expect(setError).toHaveBeenCalledWith("check failed");
      expect(runTransfer).not.toHaveBeenCalled();
    });

    it("正常系: 別のディレクトリのファイルで, 同名のものが無ければ, 確認せずにコピーすること", async () => {
      vi.mocked(readClipboardFiles).mockResolvedValue({
        paths: ["/other/a.txt"],
        cut: false,
      });
      const { result, openConfirm } = renderTransfer(
        pane("/src"),
        pane("/dst"),
      );

      await act(() => result.current.pasteFromClipboard());

      expect(openConfirm).not.toHaveBeenCalled();
      expect(runTransfer).toHaveBeenCalledWith(
        {
          kind: "copy",
          sources: ["/other/a.txt"],
          dest_dir: "/src",
          overwrite: false,
          permanent: false,
        },
        expect.any(Function),
      );
    });
  });

  describe("duplicateFile", () => {
    it("正常系: 名前を聞かずに, 同じディレクトリへ, `名前~` でコピーすること", async () => {
      const { result, openPrompt } = renderTransfer(
        pane("/src", [entry("a.txt")]),
        pane("/dst"),
      );

      await act(async () => result.current.duplicateFile());

      expect(openPrompt).not.toHaveBeenCalled();
      expect(checkConflicts).toHaveBeenCalledWith(
        ["/src/a.txt"],
        "/src",
        "a.txt~",
      );
      expect(runTransfer).toHaveBeenCalledWith(
        {
          kind: "copy",
          sources: ["/src/a.txt"],
          dest_dir: "/src",
          overwrite: false,
          permanent: false,
          dest_name: "a.txt~",
        },
        expect.any(Function),
      );
    });

    it("正常系: `名前~` が既にあれば, 番号を進めて空いている名前にすること", async () => {
      vi.mocked(checkConflicts)
        .mockResolvedValueOnce(["a.txt"])
        .mockResolvedValueOnce(["a.txt"])
        .mockResolvedValue([]);
      const { result } = renderTransfer(
        pane("/src", [entry("a.txt")]),
        pane("/dst"),
      );

      await act(async () => result.current.duplicateFile());

      expect(runTransfer).toHaveBeenCalledWith(
        expect.objectContaining({ dest_name: "a.txt.~2~" }),
        expect.any(Function),
      );
    });

    it("境界: 番号の上限まで埋まっていれば, 最後の名前でコピーを試みること", async () => {
      vi.mocked(checkConflicts).mockResolvedValue(["a.txt"]);
      const { result } = renderTransfer(
        pane("/src", [entry("a.txt")]),
        pane("/dst"),
      );

      await act(async () => result.current.duplicateFile());

      expect(runTransfer).toHaveBeenCalledWith(
        expect.objectContaining({ dest_name: "a.txt.~999~" }),
        expect.any(Function),
      );
    });

    it("異常系: 名前の確認に失敗したら, エラーにしてコピーしないこと", async () => {
      vi.mocked(checkConflicts).mockRejectedValue("check failed");
      const { result, setError } = renderTransfer(
        pane("/src", [entry("a.txt")]),
        pane("/dst"),
      );

      await act(async () => result.current.duplicateFile());

      expect(setError).toHaveBeenCalledWith("check failed");
      expect(runTransfer).not.toHaveBeenCalled();
    });

    it("境界: 対象が無ければ, エラーにすること", () => {
      const { result, setError } = renderTransfer(pane("/src"), pane("/dst"));

      act(() => result.current.duplicateFile());

      expect(setError).toHaveBeenCalledWith("対象の項目が選択されていません.");
      expect(runTransfer).not.toHaveBeenCalled();
    });

    it("異常系: 2 件以上なら, エラーにすること", async () => {
      const files = [entry("a.txt"), entry("b.txt")];
      const { result, setError } = renderTransfer(
        pane("/src", files, ["/src/a.txt", "/src/b.txt"]),
        pane("/dst"),
      );

      await act(async () => result.current.duplicateFile());

      expect(setError).toHaveBeenCalledWith("1 件だけコピーしてください.");
      expect(runTransfer).not.toHaveBeenCalled();
    });
  });

  describe("duplicatePath", () => {
    it("正常系: 項目のあるディレクトリへ, `名前~` でコピーすること (今のディレクトリの外の項目でも)", async () => {
      const { result } = renderTransfer(pane("/src"), pane("/dst"));

      await act(async () =>
        result.current.duplicatePath({
          path: "/src/sub/a.txt",
          name: "a.txt",
        }),
      );

      expect(runTransfer).toHaveBeenCalledWith(
        {
          kind: "copy",
          sources: ["/src/sub/a.txt"],
          dest_dir: "/src/sub",
          overwrite: false,
          permanent: false,
          dest_name: "a.txt~",
        },
        expect.any(Function),
      );
    });

    it("境界: 親を求められないパスでは, 今のディレクトリへコピーすること", async () => {
      const { result } = renderTransfer(pane("/src"), pane("/dst"));

      await act(async () =>
        result.current.duplicatePath({ path: "", name: "x" }),
      );

      expect(runTransfer).toHaveBeenCalledWith(
        expect.objectContaining({ dest_dir: "/src", dest_name: "x~" }),
        expect.any(Function),
      );
    });
  });

  describe("再読み込み", () => {
    it("正常系: 終わった時点で, 移動元か送り先を開いているペインだけを, 履歴を変えずに再読み込みすること", async () => {
      const files = [entry("a.txt"), entry("b.txt")];
      let finish = (): void => {};
      vi.mocked(runTransfer).mockReturnValue(
        new Promise((resolve) => {
          finish = () => resolve(SUMMARY);
        }),
      );
      const deps = {
        updatePane: vi.fn(),
        loadDirectory: vi.fn(() => Promise.resolve()),
        setError: vi.fn(),
        notify: vi.fn(),
        openConfirm: vi.fn(),
        openPrompt: vi.fn(),
        openChoice: vi.fn(),
      };
      const { result, rerender } = renderHook(
        ({ left, right }: { left: PaneState; right: PaneState }) =>
          useTransfer({
            activePane: "left",
            leftPane: left,
            rightPane: right,
            ...deps,
          }),
        {
          initialProps: {
            left: pane("/src", files, ["/src/a.txt"]),
            right: pane("/dest"),
          },
        },
      );

      let started: Promise<void> = Promise.resolve();
      act(() => {
        started = result.current.startCopy(false);
      });
      await waitFor(() => expect(runTransfer).toHaveBeenCalled());
      // 実行中に, 右ペインは別のディレクトリへ, 左ペインは送り先へ移る
      rerender({
        left: { ...pane("/dest"), historyIndex: 3 },
        right: pane("/other"),
      });
      await act(async () => {
        finish();
        await started;
      });

      expect(deps.loadDirectory).toHaveBeenCalledTimes(1);
      expect(deps.loadDirectory).toHaveBeenCalledWith("left", "/dest", {
        keepCursor: true,
        historyIndex: 3,
      });
      // マークは, 操作した項目の分だけ外す
      const updater = deps.updatePane.mock.calls[0][1] as (
        p: PaneState,
      ) => PaneState;
      expect(
        updater(pane("/src", files, ["/src/a.txt", "/src/b.txt"])).marks,
      ).toEqual(["/src/b.txt"]);
    });
  });
});

describe("describeTransfer", () => {
  const request = (sources: string[], dest_dir: string | null) => ({
    kind: "copy" as const,
    sources,
    dest_dir,
    overwrite: false,
    permanent: false,
  });

  it("正常系: 元と先が出ること", () => {
    expect(describeTransfer(request(["/a", "/b"], "/dest"))).toBe(
      "(元: /a, /b → 先: /dest)",
    );
  });

  it("正常系: 元が 4 件以上のときは, 3 件までを出して, 残りは件数にすること", () => {
    expect(
      describeTransfer(request(["/a", "/b", "/c", "/d", "/e"], "/x")),
    ).toBe("(元: /a, /b, /c ほか 2 件 → 先: /x)");
  });

  it("境界: 先が無い操作 (削除) では, 元だけが出ること", () => {
    expect(describeTransfer(request(["/a"], null))).toBe("(元: /a)");
  });
});

describe("describeOverwrites", () => {
  const request = (
    overwrite: boolean,
    dest_dir: string | null,
    src = "/s/a",
  ) => ({
    kind: "copy" as const,
    sources: [src],
    dest_dir,
    overwrite,
    permanent: false,
  });
  /** 2024/01/02 03:04:05 (UTC) の前後 1 日以内の時刻. */
  const info = (modified: number | null) =>
    ({ modified }) as Awaited<ReturnType<typeof getItemInfo>>;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: 同名のものを上書きするときは, 元と先の更新日時が出ること", async () => {
    vi.mocked(getItemInfo)
      .mockResolvedValueOnce(info(1_700_000_000))
      .mockResolvedValueOnce(info(1_700_086_400));
    const text = await describeOverwrites(request(true, "/dest/"));
    expect(getItemInfo).toHaveBeenCalledWith("/s/a");
    expect(getItemInfo).toHaveBeenCalledWith("/dest/a");
    expect(text).toMatch(
      /^ \(上書き: a 元 \d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d \/ 先 \d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d\)$/,
    );
  });

  it("正常系: Windows のパスでは, \\ でつなぐこと", async () => {
    vi.mocked(getItemInfo).mockResolvedValue(info(1_700_000_000));
    await describeOverwrites(request(true, "D:\\dest", "C:\\s\\a.txt"));
    expect(getItemInfo).toHaveBeenCalledWith("D:\\dest\\a.txt");
  });

  it("境界: 上書きでない, または先が無い (削除) ときは, 何も出さないこと", async () => {
    expect(await describeOverwrites(request(false, "/dest"))).toBe("");
    expect(await describeOverwrites(request(true, null))).toBe("");
    expect(getItemInfo).not.toHaveBeenCalled();
  });

  it("異常系: 更新日時を読めない対象は, 出さないこと", async () => {
    vi.mocked(getItemInfo).mockRejectedValue(new Error("x"));
    expect(await describeOverwrites(request(true, "/dest"))).toBe("");
  });
});
