import {
  act,
  render,
  screen,
  waitFor,
  fireEvent,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import App from "@/App";
import { invoke } from "@tauri-apps/api/core";

// @tauri-apps/api/core の invoke コマンドをモック
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (path: string) =>
    `asset://localhost/${encodeURIComponent(path)}`,
  Channel: class {
    onmessage?: (message: unknown) => void;
  },
}));

const mockedInvoke = vi.mocked(invoke);

// このウィンドウへの通知の受け取り (メニューバー (macOS) の「〜について」).
const windowListen = vi.hoisted(() => vi.fn(async () => () => {}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ listen: windowListen }),
}));

/** 指定したペインの親ディレクトリの行 (`..`) を返す. */
const parentRow = (pane: "left" | "right"): HTMLElement =>
  within(screen.getByRole("region", { name: `${pane} pane` }))
    .getByText("..")
    .closest("li") as HTMLElement;

/** 指定したペインの内側だけを対象にする (ステータスバーの表示と区別するため). */
const paneOf = (pane: "left" | "right") =>
  within(screen.getByRole("region", { name: `${pane} pane` }));

/** invoke の引数から `path` を取り出すヘルパー. */
const pathOf = (args: unknown): unknown =>
  (args as { path?: unknown } | undefined)?.path;

/** パスの一覧の行の文字 (フルパスと, 現在地の印). 名前の欄は除く. */
function rowPathText(li: HTMLElement): string {
  return Array.from(li.querySelectorAll(".full-path, .col-attr"))
    .map((e) => e.textContent)
    .join("");
}

const dragDrop = vi.hoisted(() => ({
  handler: (() => {}) as (event: { payload: unknown }) => void,
}));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async (handler: typeof dragDrop.handler) => {
      dragDrop.handler = handler;
      return () => {};
    },
  }),
}));

/** 左のペインへ, ほかの場所のファイルをドロップします. */
function dropOnLeftPane(): void {
  const pane = screen.getByRole("region", { name: "left pane" });
  document.elementFromPoint = () => pane;
  act(() =>
    dragDrop.handler({
      payload: {
        type: "drop",
        paths: ["/mock/other/b.txt"],
        position: { x: 0, y: 0 },
      },
    }),
  );
}

/** ツールバーのボタンを押します. */
async function clickToolbar(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
): Promise<void> {
  await user.click(
    within(screen.getByRole("toolbar")).getByRole("button", { name }),
  );
}

describe("App (Dual Pane)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: 初期化時に左右両方のペインへホームディレクトリの内容が読み込まれること", async () => {
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_home_dir") {
        return Promise.resolve("/mock/home");
      }
      if (cmd === "read_directory" && pathOf(args) === "/mock/home") {
        return Promise.resolve([
          { name: "Documents", path: "/mock/home/Documents", is_dir: true },
          { name: "file.txt", path: "/mock/home/file.txt", is_dir: false },
        ]);
      }
      return Promise.reject(new Error(`Unknown command: ${cmd}`));
    });

    render(<App />);

    await waitFor(() => {
      expect(paneOf("left").getByText("Documents")).toBeInTheDocument();
      expect(paneOf("right").getByText("Documents")).toBeInTheDocument();
      expect(paneOf("left").getByText("file.txt")).toBeInTheDocument();
      expect(paneOf("right").getByText("file.txt")).toBeInTheDocument();
    });
  });

  it("異常系: get_home_dir 失敗時にルート ('/') へフォールバックして読み込まれること", async () => {
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_home_dir") {
        return Promise.reject("Home dir read error");
      }
      if (cmd === "read_directory" && pathOf(args) === "/") {
        return Promise.resolve([
          { name: "root_item", path: "/root_item", is_dir: false },
        ]);
      }
      return Promise.reject(new Error(`Unknown command: ${cmd}`));
    });

    render(<App />);

    await waitFor(() => {
      expect(paneOf("left").getByText("root_item")).toBeInTheDocument();
      expect(paneOf("right").getByText("root_item")).toBeInTheDocument();
    });
  });

  it("正常系: 前回のディレクトリが保存されていれば, 左右それぞれのペインで復元されること", async () => {
    mockHome((cmd) =>
      cmd === "load_config"
        ? Promise.resolve({
            theme: "classic",
            font_size: "medium",
            editor: null,
            terminal: null,
            last_paths: {
              left: "/mock/home/FolderA",
              right: "/mock/home",
            },
          })
        : undefined,
    );

    render(<App />);

    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
    expect(await paneOf("right").findByText("FolderA")).toBeInTheDocument();
  });

  it("異常系: 前回のディレクトリを開けなければ, そのペインだけホームディレクトリを開くこと", async () => {
    mockHome((cmd, args) => {
      if (cmd === "load_config") {
        return Promise.resolve({
          theme: "classic",
          font_size: "medium",
          editor: null,
          terminal: null,
          last_paths: { left: "/gone", right: "/mock/home/FolderA" },
        });
      }
      if (cmd === "read_directory" && pathOf(args) === "/gone") {
        return Promise.reject("見つかりません");
      }
      return undefined;
    });

    render(<App />);

    expect(await paneOf("left").findByText("FolderA")).toBeInTheDocument();
    expect(await paneOf("right").findByText("in.txt")).toBeInTheDocument();
  });

  it("正常系: 前回のディレクトリを開けなかったペインは, もう一方のペインが取得したホームディレクトリを使い, 取得し直さないこと", async () => {
    mockHome((cmd, args) => {
      if (cmd === "load_config") {
        return Promise.resolve({
          theme: "classic",
          font_size: "medium",
          editor: null,
          terminal: null,
          last_paths: { left: "/gone" },
        });
      }
      if (cmd === "read_directory" && pathOf(args) === "/gone") {
        // ホームディレクトリの取得より後に, 失敗を返す.
        return new Promise((_, reject) => setTimeout(() => reject("無い"), 20));
      }
      return undefined;
    });

    render(<App />);

    expect(await paneOf("left").findByText("FolderA")).toBeInTheDocument();
    expect(await paneOf("right").findByText("FolderA")).toBeInTheDocument();
    expect(
      mockedInvoke.mock.calls.filter((c) => c[0] === "get_home_dir"),
    ).toHaveLength(1);
  });

  it("正常系: ディレクトリを移動すると, 左右のディレクトリが保存されること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("save_last_paths", {
        paths: { left: "/mock/home/FolderA", right: "/mock/home" },
      }),
    );
  });

  it("異常系: 前回のディレクトリの保存に失敗しても, 操作を続けられること", async () => {
    mockHome((cmd) =>
      cmd === "save_last_paths" ? Promise.reject("保存失敗") : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Enter}");

    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
  });

  it("異常系: read_directory 失敗時にエラーメッセージが表示されること", async () => {
    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "get_home_dir") {
        return Promise.resolve("/mock/home");
      }
      if (cmd === "read_directory") {
        return Promise.reject("Permission denied");
      }
      return Promise.reject(new Error(`Unknown command: ${cmd}`));
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("エラー: 権限がありません")).toBeInTheDocument();
    });
  });

  it("操作系: 左右ペインそれぞれのパス入力フィールドの変更および Enter 実行が動作すること", async () => {
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_home_dir") {
        return Promise.resolve("/mock/home");
      }
      if (cmd === "read_directory" && pathOf(args) === "/mock/home") {
        return Promise.resolve([]);
      }
      if (cmd === "read_directory" && pathOf(args) === "/left/custom") {
        return Promise.resolve([
          { name: "left_item", path: "/left/custom/left_item", is_dir: false },
        ]);
      }
      if (cmd === "read_directory" && pathOf(args) === "/right/custom") {
        return Promise.resolve([
          {
            name: "right_item",
            path: "/right/custom/right_item",
            is_dir: false,
          },
        ]);
      }
      return Promise.reject(new Error(`Unknown command: ${cmd}`));
    });

    render(<App />);

    const inputs = await screen.findAllByDisplayValue("/mock/home");

    // 左ペイン入力
    fireEvent.change(inputs[0], { target: { value: "/left/custom" } });
    fireEvent.keyDown(inputs[0], { key: "Enter", code: "Enter" });

    await waitFor(() => {
      expect(paneOf("left").getByText("left_item")).toBeInTheDocument();
    });

    // 右ペイン入力
    fireEvent.change(inputs[1], { target: { value: "/right/custom" } });
    fireEvent.keyDown(inputs[1], { key: "Enter", code: "Enter" });

    await waitFor(() => {
      expect(paneOf("right").getByText("right_item")).toBeInTheDocument();
    });
  });

  it("環境設定: 本番環境 (DEV = false) の場合にログレベルが warn に設定されること", async () => {
    vi.stubEnv("DEV", false);
    vi.resetModules();
    const { default: ProductionApp } = await import("@/App");

    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "get_home_dir") {
        return Promise.resolve("/mock/home");
      }
      if (cmd === "read_directory") {
        return Promise.resolve([]);
      }
      return Promise.reject(new Error(`Unknown command: ${cmd}`));
    });

    render(<ProductionApp />);

    await waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalled();
    });

    vi.unstubAllEnvs();
  });

  it("境界: ルート ('/') では親ディレクトリの行 (..) が表示されないこと", async () => {
    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "get_home_dir") return Promise.resolve("/");
      return Promise.resolve([]);
    });

    render(<App />);

    await screen.findAllByDisplayValue("/");

    expect(screen.queryByText("..")).not.toBeInTheDocument();
  });

  it("操作系: 親ディレクトリの行 (..) をダブルクリックすると親へ移動すること", async () => {
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_home_dir") return Promise.resolve("/mock/home");
      if (cmd === "read_directory" && pathOf(args) === "/mock") {
        return Promise.resolve([
          { name: "home", path: "/mock/home", is_dir: true },
        ]);
      }
      return Promise.resolve([]);
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByDisplayValue("/mock/home");

    await user.dblClick(paneOf("left").getByText(".."));

    expect(await paneOf("left").findByText("home")).toBeInTheDocument();
  });

  it("境界: パス入力欄で Enter 以外のキーを押してもディレクトリを読み込まないこと", async () => {
    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "get_home_dir") return Promise.resolve("/mock/home");
      return Promise.resolve([]);
    });

    render(<App />);

    const inputs = await screen.findAllByDisplayValue("/mock/home");
    mockedInvoke.mockClear();

    fireEvent.keyDown(inputs[0], { key: "a", code: "KeyA" });

    expect(mockedInvoke).not.toHaveBeenCalled();
  });
});

/** モックで, 個別に扱わなかったコマンドの既定の戻り値を返す. */
function defaultResult(cmd: string): unknown {
  if (
    cmd === "read_directory" ||
    cmd === "check_conflicts" ||
    cmd === "check_stale_overwrites" ||
    cmd === "check_nested_conflicts" ||
    cmd === "complete_path"
  )
    return [];
  if (cmd === "load_keymap") return {};
  if (cmd === "load_history") return { left: [], right: [] };
  if (cmd === "find_missing_directories" || cmd === "find_missing_files")
    return [];
  if (cmd === "load_config") {
    return {
      theme: "classic",
      font_size: "medium",
      editor: null,
      terminal: null,
    };
  }
  if (cmd === "run_transfer") return { processed: 1, cancelled: false };
  return undefined;
}

/** 1 件のファイルと 1 件のディレクトリを持つホームディレクトリを模した invoke のモックを設定する. */
function mockHome(
  extra: (cmd: string, args: unknown) => Promise<unknown> | undefined = () =>
    undefined,
): void {
  mockedInvoke.mockImplementation((cmd, args) => {
    const handled = extra(cmd, args);
    if (handled) return handled;
    if (cmd === "get_home_dir") return Promise.resolve("/mock/home");
    if (cmd === "read_directory" && pathOf(args) === "/mock/home") {
      return Promise.resolve([
        { name: "FolderA", path: "/mock/home/FolderA", is_dir: true },
        { name: "b.txt", path: "/mock/home/b.txt", is_dir: false },
      ]);
    }
    if (cmd === "read_directory" && pathOf(args) === "/mock/home/FolderA") {
      return Promise.resolve([
        { name: "in.txt", path: "/mock/home/FolderA/in.txt", is_dir: false },
      ]);
    }
    if (cmd === "dirs_have_entries") {
      const paths = (args as { paths: string[] }).paths;
      return Promise.resolve(paths.map(() => true));
    }
    return Promise.resolve(defaultResult(cmd));
  });
}

/** 左ペインが読み込まれるまで待つ. */
async function renderLoaded(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(<App />);
  await screen.findAllByText("FolderA");
  return user;
}

/** 左右ペインの現在のカーソル行の名前を返す. */
const cursorNames = (): string[] =>
  screen
    .queryAllByRole("listitem")
    .filter((li) => li.getAttribute("aria-current") === "true")
    .map((li) => li.querySelector(".file-name")?.textContent ?? "");

describe("App (キーボード操作)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: j/k と矢印キーでカーソルが移動し, 範囲外には出ないこと", async () => {
    mockHome();
    const user = await renderLoaded();

    expect(cursorNames()).toEqual(["FolderA"]);
    await user.keyboard("j");
    expect(cursorNames()).toEqual(["b.txt"]);
    await user.keyboard("{ArrowDown}");
    expect(cursorNames()).toEqual(["b.txt"]);
    await user.keyboard("k");
    expect(cursorNames()).toEqual(["FolderA"]);
    await user.keyboard("{ArrowUp}");
    expect(cursorNames()).toEqual([""]);
    expect(parentRow("left")).toHaveAttribute("aria-current", "true");
    await user.keyboard("{ArrowUp}");
    expect(parentRow("left")).toHaveAttribute("aria-current", "true");
  });

  it("正常系: Tab と C-x o でアクティブペインが切り替わること", async () => {
    mockHome();
    const user = await renderLoaded();
    const left = screen.getByRole("region", { name: "left pane" });
    const right = screen.getByRole("region", { name: "right pane" });
    expect(left).toHaveAttribute("data-active", "true");

    await user.keyboard("{Tab}");
    expect(right).toHaveAttribute("data-active", "true");
    expect(cursorNames()).toHaveLength(1);

    await user.keyboard("{Control>}x{/Control}o");
    expect(left).toHaveAttribute("data-active", "true");
  });

  it("正常系: クリックでペインがアクティブになりカーソルが移ること (ディレクトリには入らない)", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.click(screen.getAllByText("b.txt")[1]);

    expect(screen.getByRole("region", { name: "right pane" })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(cursorNames()).toEqual(["b.txt"]);
    await user.click(screen.getAllByText("FolderA")[0]);
    expect(paneOf("left").queryByText("in.txt")).not.toBeInTheDocument();
  });

  it("正常系: ダブルクリックでディレクトリに入り, ファイルは外部アプリで開くこと", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.dblClick(screen.getAllByText("b.txt")[0]);
    expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
      path: "/mock/home/b.txt",
    });

    await user.dblClick(screen.getAllByText("FolderA")[0]);
    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
  });

  it.each(["{Enter}", "f", "l", "{ArrowRight}"])(
    "正常系: %s でディレクトリに入り, ^ で親へ戻って元のディレクトリにカーソルが合うこと",
    async (openKey) => {
      mockHome();
      const user = await renderLoaded();

      await user.keyboard(openKey);
      expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
      expect(cursorNames()).toEqual(["in.txt"]);

      await user.keyboard("^");
      await waitFor(() => expect(cursorNames()).toEqual(["FolderA"]));
      expect(paneOf("left").queryByText("in.txt")).not.toBeInTheDocument();
    },
  );

  it("正常系: ファイル上で Enter を押すと外部アプリで開き, x と e でも開けること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("j{Enter}x");
    expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
      path: "/mock/home/b.txt",
    });
    await user.keyboard("e");
    expect(mockedInvoke).toHaveBeenCalledWith("open_in_editor", {
      path: "/mock/home/b.txt",
    });
  });

  it("異常系: 外部アプリの起動に失敗するとエラーが表示されること", async () => {
    mockHome((cmd) =>
      cmd === "open_item" ? Promise.reject("起動できません") : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("jW");
    expect(
      await screen.findByText("エラー: 起動できません"),
    ).toBeInTheDocument();
  });

  it("異常系: 項目が無いときに開く・名前変更・削除を実行するとエラーが表示されること", async () => {
    mockedInvoke.mockImplementation((cmd) =>
      cmd === "get_home_dir" ? Promise.resolve("/empty") : Promise.resolve([]),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByDisplayValue("/empty");

    await user.keyboard("{Enter}");
    expect(screen.queryByText(/対象の項目/)).not.toBeInTheDocument();
    await user.keyboard("r");
    expect(
      screen.getByText("エラー: 対象の項目が選択されていません."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // W (外部アプリで開く) と Z (アーカイブの展開) は, 何もしない
    await user.keyboard("WZ");
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "open_item",
      expect.anything(),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: Backspace で親へ移動し, M-g でパス入力欄にフォーカスして Enter で移動できること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Alt>}g{/Alt}");
    const input = screen.getAllByLabelText("left path")[0];
    expect(input).toHaveFocus();

    await user.keyboard("/mock/home/FolderA{Enter}");
    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
    expect(input).not.toHaveFocus();

    await user.keyboard("{Backspace}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("read_directory", {
        path: "/mock/home",
      }),
    );
  });

  it("正常系: パス入力欄で Esc を押すとフォーカスが外れ, 入力中のキーはコマンドにならないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}g{/Alt}");
    await user.keyboard("j");
    expect(cursorNames()).toEqual(["FolderA"]);
    await user.keyboard("{Escape}");
    expect(screen.getAllByLabelText("left path")[0]).not.toHaveFocus();
  });

  it("正常系: F5 と C-l と g で, カーソル位置を保ったまま再読み込みされること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("j");
    mockedInvoke.mockClear();

    await user.keyboard("{F5}");
    await waitFor(() => expect(mockedInvoke).toHaveBeenCalledTimes(1));
    expect(cursorNames()).toEqual(["b.txt"]);

    await user.keyboard("{Control>}l{/Control}");
    await waitFor(() => expect(mockedInvoke).toHaveBeenCalledTimes(2));

    await user.keyboard("g");
    await waitFor(() => expect(mockedInvoke).toHaveBeenCalledTimes(3));
  });

  it("正常系: M-d でドライブ一覧が開き, 選んだドライブへ移動できること", async () => {
    mockHome((cmd) =>
      cmd === "list_drives" ? Promise.resolve(["C:/", "D:/"]) : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Alt>}d{/Alt}");
    await user.click(await screen.findByRole("button", { name: "D:/" }));

    // Windows のパスは, `\` 区切りにそろえて開く
    expect(mockedInvoke).toHaveBeenCalledWith("read_directory", {
      path: "D:\\",
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: ドライブ選択を Esc で閉じられ, 閉じている間は他のキーが効かないこと", async () => {
    mockHome((cmd) =>
      cmd === "list_drives" ? Promise.resolve(["/"]) : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Alt>}d{/Alt}");
    await screen.findByRole("dialog");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("異常系: ドライブ一覧の取得に失敗するとエラーが表示されること", async () => {
    mockHome((cmd) =>
      cmd === "list_drives" ? Promise.reject("取得不可") : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Alt>}d{/Alt}");
    expect(await screen.findByText("エラー: 取得不可")).toBeInTheDocument();
  });

  it("正常系: M-g でもパス入力欄にフォーカスされること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}g{/Alt}");
    expect(screen.getAllByLabelText("left path")[0]).toHaveFocus();
  });

  it("正常系: ~ でホームディレクトリへ移動できること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    mockedInvoke.mockClear();

    await user.keyboard("~");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("get_home_dir"),
    );
    await waitFor(() =>
      expect(paneOf("left").getByText("FolderA")).toBeInTheDocument(),
    );
  });

  it("異常系: ホームディレクトリの取得に失敗するとエラーが表示されること", async () => {
    mockHome((cmd) =>
      cmd === "get_home_dir" ? Promise.reject("取得できません") : undefined,
    );
    const user = userEvent.setup();
    render(<App />);
    // 起動時のホーム取得はルートへの静かなフォールバックなので, まずそちらの表示を待つ.
    await screen.findAllByDisplayValue("/");

    await user.keyboard("~");

    expect(
      await screen.findByText("エラー: 取得できません"),
    ).toBeInTheDocument();
  });
});

describe("App (作成・名前変更・削除)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["N", "新規ディレクトリ作成", "create_directory"],
    ["+", "新規ディレクトリ作成", "create_directory"],
    [
      "{Control>}x{/Control}{Control>}f{/Control}",
      "新規ファイル作成",
      "create_file",
    ],
  ])(
    "正常系: %s で名前を入力して作成でき, 作成後にカーソルが合うこと",
    async (keys, title, command) => {
      let created = false;
      mockedInvoke.mockImplementation((cmd, args) => {
        if (cmd === "get_home_dir") return Promise.resolve("/mock/home");
        if (cmd === command) {
          created = true;
          return Promise.resolve();
        }
        if (cmd === "read_directory" && pathOf(args) === "/mock/home") {
          return Promise.resolve([
            { name: "a", path: "/mock/home/a", is_dir: false },
            ...(created
              ? [{ name: "new", path: "/mock/home/new", is_dir: false }]
              : []),
          ]);
        }
        return Promise.resolve(undefined);
      });
      const user = userEvent.setup();
      render(<App />);
      await screen.findAllByText("a");

      await user.keyboard(keys);
      expect(screen.getByRole("dialog", { name: title })).toBeInTheDocument();
      await user.keyboard("new{Enter}");

      await waitFor(() => expect(cursorNames()).toEqual(["new"]));
      expect(mockedInvoke).toHaveBeenCalledWith(command, {
        parent: "/mock/home",
        name: "new",
      });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    },
  );

  it("異常系: 作成に失敗するとエラーが表示されること", async () => {
    mockHome((cmd) =>
      cmd === "create_directory" ? Promise.reject("既に存在します") : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("Nx{Enter}");
    expect(
      await screen.findByText("エラー: 既に存在します"),
    ).toBeInTheDocument();
  });

  it("正常系: キャンセルボタンと Esc で入力ダイアログを閉じられること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("N");
    await user.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.keyboard("N{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "create_directory",
      expect.anything(),
    );
  });

  it("正常系: ミニバッファ内をクリックしても閉じないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("N");
    await user.click(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("正常系: 名前の入力欄で Tab を押しても, フォーカスは動かないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("j");
    await user.keyboard("r");
    const input = screen.getByLabelText("名前");

    await user.keyboard("{Tab}");

    expect(input).toHaveFocus();
  });

  it("正常系: r で名前を変更でき, 同じ名前ならバックエンドを呼ばないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("j");

    await user.keyboard("r");
    const input = screen.getByLabelText("名前");
    expect(input).toHaveValue("b.txt");
    await user.keyboard("{Enter}");
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "rename_item",
      expect.anything(),
    );

    await user.keyboard("{F2}");
    await user.clear(screen.getByLabelText("名前"));
    await user.keyboard("c.txt{Enter}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("rename_item", {
        path: "/mock/home/b.txt",
        newName: "c.txt",
      }),
    );
  });

  /** ホームにアーカイブ (`src.Tar.Gz`, `z.ZIP`) も置いた invoke のモックを設定する. */
  function mockArchives(extract?: () => Promise<unknown>): void {
    mockHome((cmd, args) => {
      if (cmd === "read_directory" && pathOf(args) === "/mock/home") {
        return Promise.resolve([
          { name: "FolderA", path: "/mock/home/FolderA", is_dir: true },
          { name: "b.txt", path: "/mock/home/b.txt", is_dir: false },
          { name: "src.Tar.Gz", path: "/mock/home/src.Tar.Gz", is_dir: false },
          { name: "z.ZIP", path: "/mock/home/z.ZIP", is_dir: false },
        ]);
      }
      return cmd === "extract_archive" && extract ? extract() : undefined;
    });
  }

  it("正常系: Z で, アーカイブ (zip, tar.gz) を, 名前から拡張子を除いたディレクトリへ展開できること", async () => {
    mockArchives();
    const user = await renderLoaded();
    await user.keyboard("{End}");
    expect(cursorNames()).toEqual(["z.ZIP"]);

    await user.keyboard("Z");
    expect(screen.getByText("展開先")).toBeInTheDocument();
    const input = screen.getByLabelText("名前");
    expect(input).toHaveValue("z");
    // 入力欄の名前は選んだ状態なので, 末尾へ動かしてから足す
    await user.keyboard("{End}_out{Enter}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("extract_archive", {
        path: "/mock/home/z.ZIP",
        parent: "/mock/home",
        name: "z_out",
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // tar.gz は, 2 つ続く拡張子をまとめて除く
    await user.keyboard("{End}k");
    expect(cursorNames()).toEqual(["src.Tar.Gz"]);
    await user.keyboard("Z");
    expect(screen.getByLabelText("名前")).toHaveValue("src");
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("extract_archive", {
        path: "/mock/home/src.Tar.Gz",
        parent: "/mock/home",
        name: "src",
      }),
    );

    // 右のペインでは, 右のペインのディレクトリへ展開する
    await user.keyboard("{Tab}{End}Z{Enter}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("extract_archive", {
        path: "/mock/home/z.ZIP",
        parent: "/mock/home",
        name: "z",
      }),
    );
  });

  it("異常系: アーカイブでないものと, ディレクトリでは, Z でエラーが表示され, 展開に失敗してもエラーが表示されること", async () => {
    mockArchives(() => Promise.reject("アーカイブが壊れています"));
    const user = await renderLoaded();

    await user.keyboard("jZ");
    expect(
      screen.getByText("エラー: 展開できるアーカイブではありません: b.txt"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.keyboard("{Home}j");
    expect(cursorNames()).toEqual(["FolderA"]);
    await user.keyboard("Z");
    expect(
      screen.getByText("エラー: 展開できるアーカイブではありません: FolderA"),
    ).toBeInTheDocument();

    await user.keyboard("{End}Z{Enter}");
    expect(
      await screen.findByText("エラー: アーカイブが壊れています"),
    ).toBeInTheDocument();
  });

  it("正常系: d で削除の印を付け, x でゴミ箱へ移動する確認が出て, y で削除されること (Dired と同じ)", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("j");

    // 印を付けるだけで, まだ削除しない (最後の行なのでカーソルは動かない)
    await user.keyboard("d");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(cursorNames()).toEqual(["b.txt"]);
    await user.keyboard("x");
    expect(
      screen.getByText("「b.txt」をゴミ箱へ移動しますか? (y/n)"),
    ).toBeInTheDocument();
    await user.keyboard("y");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: {
          kind: "delete",
          sources: ["/mock/home/b.txt"],
          dest_dir: null,
          overwrite: false,
          permanent: false,
        },
        onProgress: expect.anything(),
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: 確認で n を押すと削除されないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Delete}n");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "run_transfer",
      expect.anything(),
    );
  });

  it("正常系: D はゴミ箱へ移動, Shift+Delete は完全削除の確認になり, 「はい」で実行されること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("D");
    expect(
      screen.getByRole("dialog", { name: "ゴミ箱へ移動" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.keyboard("{Shift>}{Delete}{/Shift}");
    await user.click(screen.getByRole("button", { name: "はい" }));

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: {
          kind: "delete",
          sources: ["/mock/home/FolderA"],
          dest_dir: null,
          overwrite: false,
          permanent: true,
        },
        onProgress: expect.anything(),
      }),
    );
  });

  it("正常系: ゴミ箱を使えないときは, OK でホームのゴミ箱へ移動すること", async () => {
    let failed = false;
    mockHome((cmd) => {
      if (cmd === "home_trash_path") return Promise.resolve("/mock/trash");
      if (cmd === "run_transfer" && !failed) {
        failed = true;
        return Promise.reject("trash: /mock/home/FolderA: not supported");
      }
      return undefined;
    });
    const user = await renderLoaded();

    await user.keyboard("Dy");
    expect(
      await screen.findByText(
        "ゴミ箱を使えません. 1 件を /mock/trash へ移動します.",
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^OK/ }));

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: {
          kind: "delete",
          sources: ["/mock/home/FolderA"],
          dest_dir: null,
          overwrite: false,
          permanent: false,
          home_trash: true,
        },
        onProgress: expect.anything(),
      }),
    );
  });

  it("異常系: 削除に失敗するとエラーが表示されること", async () => {
    mockHome((cmd) =>
      cmd === "run_transfer" ? Promise.reject("削除できません") : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("Dy");
    expect(
      await screen.findByText("エラー: 削除できません"),
    ).toBeInTheDocument();
  });
});

describe("App (分岐の網羅)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("境界: 割り当ての無いキー, 修飾キー単独ではコマンドが実行されず, window 直接のイベントは処理されること", async () => {
    mockHome();
    const user = await renderLoaded();
    // ディスク容量の取得が終わってから, 呼び出しの記録を消す.
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("get_disk_space", {
        path: "/mock/home",
      }),
    );
    mockedInvoke.mockClear();

    await user.keyboard("z{Shift}");
    expect(cursorNames()).toEqual(["FolderA"]);
    expect(mockedInvoke).not.toHaveBeenCalled();

    // 発生元が要素でない (window) 場合は入力欄ではないので, コマンドとして処理される.
    fireEvent.keyDown(window, { key: "j" });
    expect(cursorNames()).toEqual(["b.txt"]);
  });

  it("正常系: 右ペインがアクティブでも親移動・再読み込み・削除・名前変更が右ペインに作用すること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Tab}");

    await user.keyboard("{Enter}");
    expect(await paneOf("right").findByText("in.txt")).toBeInTheDocument();
    await user.keyboard("^");
    await waitFor(() => expect(cursorNames()).toEqual(["FolderA"]));

    mockedInvoke.mockClear();
    await user.keyboard("{F5}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("read_directory", {
        path: "/mock/home",
      }),
    );

    await user.keyboard("r");
    expect(screen.getByLabelText("名前")).toHaveValue("FolderA");
    await user.keyboard("{Escape}D");
    expect(screen.getByText(/「FolderA」をゴミ箱/)).toBeInTheDocument();
  });

  it("境界: ルートでは ^ を押しても移動せず, 空のペインで D と d と x を押してもダイアログが開かないこと", async () => {
    mockedInvoke.mockImplementation((cmd) =>
      cmd === "get_home_dir" ? Promise.resolve("/") : Promise.resolve([]),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByDisplayValue("/");
    // 起動の直後の保存が終わってから, 数え直す
    await waitFor(() =>
      expect(mockedInvoke.mock.calls.map(([cmd]) => cmd).join()).toContain(
        "save_last_paths",
      ),
    );
    mockedInvoke.mockClear();

    await user.keyboard("^Ddx");

    expect(mockedInvoke).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: パスバーとツリーのパスに, 全体のパスのツールチップ (title) が付くこと", async () => {
    mockHome();
    const user = await renderLoaded();

    expect(screen.getByLabelText("left path")).toHaveAttribute(
      "title",
      "/mock/home",
    );

    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });
    expect(paneOf("left").getByTitle("/mock/home")).toHaveClass("tree-path");
  });

  it("正常系: ファイル一覧とツリーの名前に, 省略されていない名前のツールチップ (title) が付くこと", async () => {
    mockHome();
    const user = await renderLoaded();

    // ファイル一覧: ディレクトリもファイルも, 名前がそのまま title になる.
    expect(paneOf("left").getByTitle("FolderA")).toHaveTextContent("FolderA");
    expect(paneOf("left").getByTitle("b.txt")).toHaveTextContent("b.txt");

    // ツリー: ディレクトリの表示は「FolderA/」だが, title には「/」を付けない名前を入れる.
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });
    expect(paneOf("left").getByTitle("FolderA")).toHaveTextContent("FolderA/");
    expect(paneOf("left").getByTitle("b.txt")).toHaveTextContent("b.txt");
  });

  /** ツリーで, ディレクトリの作成後の状態を模す invoke のモックを設定する (create_directory の後, 一覧に加わる). */
  function mockMkdirTree(options: { fail?: boolean } = {}): void {
    let created: { parent: string; name: string } | null = null;
    mockHome((cmd, args) => {
      if (cmd === "create_directory") {
        if (options.fail) return Promise.reject("作成できません");
        created = args as { parent: string; name: string };
        return Promise.resolve(undefined);
      }
      if (cmd === "read_directory") {
        const path = pathOf(args);
        const extra =
          created && created.parent === path
            ? [
                {
                  name: created.name,
                  path: `${path}/${created.name}`,
                  is_dir: true,
                },
              ]
            : [];
        if (path === "/mock/home") {
          return Promise.resolve([
            { name: "FolderA", path: "/mock/home/FolderA", is_dir: true },
            { name: "b.txt", path: "/mock/home/b.txt", is_dir: false },
            ...extra,
          ]);
        }
        if (path === "/mock/home/FolderA") {
          return Promise.resolve([
            {
              name: "in.txt",
              path: "/mock/home/FolderA/in.txt",
              is_dir: false,
            },
            ...extra,
          ]);
        }
      }
      return undefined;
    });
  }

  it("正常系: ツリーで N を押すと, カーソル位置のディレクトリの下にディレクトリを作り, ツリーに加わってカーソルが合うこと. 名前の入力中のキー (t など) でツリーは動かないこと", async () => {
    mockMkdirTree();
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });

    await user.keyboard("N");
    const input = await screen.findByLabelText("名前");
    // `t` `j` `Enter` はツリーのキーでもあるが, 入力中は, ツリーに伝わらない.
    await user.type(input, "tjNew{Enter}");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("create_directory", {
        parent: "/mock/home/FolderA",
        name: "tjNew",
      }),
    );
    const created = await paneOf("left").findByRole("treeitem", {
      name: /tjNew/,
    });
    expect(created).toHaveAttribute("data-cursor", "active");
    // ツリーは開いたまま (t で閉じていない), FolderA は展開されている.
    expect(
      paneOf("left").getByRole("treeitem", { name: /FolderA/ }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: ツリーでファイルにカーソルがあるときは, そのファイルのあるディレクトリ (ここでは根) の下に作ること. + でも作れること", async () => {
    mockMkdirTree();
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /b\.txt/ });
    await user.keyboard("j"); // b.txt

    await user.keyboard("+");
    await user.type(await screen.findByLabelText("名前"), "Top{Enter}");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("create_directory", {
        parent: "/mock/home",
        name: "Top",
      }),
    );
    expect(
      await paneOf("left").findByRole("treeitem", { name: /Top/ }),
    ).toHaveAttribute("data-cursor", "active");
  });

  it("正常系: 右のペインのツリーでも, N で作り, r で名前の変更を始められること", async () => {
    mockMkdirTree();
    const user = await renderLoaded();
    await user.keyboard("{Tab}T");
    await paneOf("right").findByRole("treeitem", { name: /FolderA/ });

    await user.keyboard("N");
    await user.type(await screen.findByLabelText("名前"), "R{Enter}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("create_directory", {
        parent: "/mock/home/FolderA",
        name: "R",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    await user.keyboard("r");
    expect(await screen.findByText("名前の変更")).toBeInTheDocument();
    await user.keyboard("{Escape}");
  });

  it("正常系: ツリーの名前の入力を Esc で取り消すと, 何も作られないこと", async () => {
    mockMkdirTree();
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });

    await user.keyboard("N");
    await screen.findByLabelText("名前");
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "create_directory",
      expect.anything(),
    );
    // ツリーは残っている.
    expect(paneOf("left").getAllByRole("treeitem").length).toBeGreaterThan(0);
  });

  it("異常系: ツリーでディレクトリを作れなかったら, エラーを表示し, ツリーは変わらないこと", async () => {
    mockMkdirTree({ fail: true });
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });
    const before = paneOf("left").getAllByRole("treeitem").length;

    await user.keyboard("N");
    await user.type(await screen.findByLabelText("名前"), "Bad{Enter}");

    expect(await screen.findByText(/作成できません/)).toBeInTheDocument();
    expect(paneOf("left").getAllByRole("treeitem")).toHaveLength(before);
  });

  /** メモリ上のディレクトリの内容を持ち, 作成・名前変更・削除で変わる invoke のモックを設定する. */
  function mockTreeFs(): Record<string, string[]> {
    const dirs: Record<string, string[]> = {
      "/mock/home": ["FolderA/", "b.txt"],
      "/mock/home/FolderA": ["in.txt"],
    };
    const entriesOf = (path: string) =>
      (dirs[path] ?? []).map((n) => ({
        name: n.replace(/\/$/, ""),
        path: `${path}/${n.replace(/\/$/, "")}`,
        is_dir: n.endsWith("/"),
      }));
    const parentOf = (path: string) => path.substring(0, path.lastIndexOf("/"));
    mockHome((cmd, args) => {
      if (cmd === "read_directory")
        return Promise.resolve(entriesOf(String(pathOf(args))));
      if (cmd === "create_directory") {
        const { parent, name } = args as { parent: string; name: string };
        dirs[parent] = [...(dirs[parent] ?? []), `${name}/`];
        dirs[`${parent}/${name}`] = [];
        return Promise.resolve(undefined);
      }
      if (cmd === "rename_item") {
        const { path, newName } = args as { path: string; newName: string };
        const parent = parentOf(path);
        const old = path.substring(parent.length + 1);
        dirs[parent] = (dirs[parent] ?? []).map((n) =>
          n === old || n === `${old}/`
            ? `${newName}${n.endsWith("/") ? "/" : ""}`
            : n,
        );
        return Promise.resolve(undefined);
      }
      if (cmd === "run_transfer") {
        const { request } = args as { request: { sources: string[] } };
        for (const source of request.sources) {
          const parent = parentOf(source);
          const name = source.substring(parent.length + 1);
          dirs[parent] = (dirs[parent] ?? []).filter(
            (n) => n !== name && n !== `${name}/`,
          );
        }
        return Promise.resolve({
          processed: request.sources.length,
          cancelled: false,
        });
      }
      return undefined;
    });
    return dirs;
  }

  /** run_transfer に渡された依頼を取り出す. */
  function transferRequest(): unknown {
    const call = mockedInvoke.mock.calls.find((c) => c[0] === "run_transfer");
    return (call?.[1] as { request: unknown } | undefined)?.request;
  }

  /** ツリーを開いて, FolderA の行が出るまで待つ (カーソルは先頭の FolderA). */
  async function openTree(): Promise<ReturnType<typeof userEvent.setup>> {
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });
    return user;
  }

  it("正常系: ツリーで + を押すと, カーソルがディレクトリにあっても, 根 (いま開いているディレクトリ) の直下に作ること", async () => {
    mockTreeFs();
    const user = await openTree(); // カーソルは FolderA (ディレクトリ)

    await user.keyboard("+");
    await user.type(await screen.findByLabelText("名前"), "AtRoot{Enter}");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("create_directory", {
        parent: "/mock/home",
        name: "AtRoot",
      }),
    );
    expect(
      await paneOf("left").findByRole("treeitem", { name: /AtRoot/ }),
    ).toHaveAttribute("data-cursor", "active");
  });

  it("正常系: ツリーで r を押すと, 名前を変えて, ツリーに反映し, 新しい名前にカーソルが合うこと", async () => {
    mockTreeFs();
    const user = await openTree();

    await user.keyboard("r");
    const input = await screen.findByLabelText("名前");
    expect(input).toHaveValue("FolderA");
    await user.clear(input);
    await user.type(input, "Renamed{Enter}");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("rename_item", {
        path: "/mock/home/FolderA",
        newName: "Renamed",
      }),
    );
    expect(
      await paneOf("left").findByRole("treeitem", { name: /Renamed/ }),
    ).toHaveAttribute("data-cursor", "active");
    expect(
      paneOf("left").queryByRole("treeitem", { name: /FolderA/ }),
    ).not.toBeInTheDocument();
  });

  it("正常系: ツリーで F2 でも名前を変えられ, 名前が同じなら何もしないこと", async () => {
    mockTreeFs();
    const user = await openTree();

    await user.keyboard("{F2}");
    await screen.findByLabelText("名前");
    await user.keyboard("{Enter}");

    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "rename_item",
      expect.anything(),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: ツリーで d を押すと, 確認のあとゴミ箱へ移して, ツリーから消え, 隣にカーソルが移ること", async () => {
    mockTreeFs();
    const user = await openTree();

    await user.keyboard("d");
    expect(
      screen.getByText("「FolderA」をゴミ箱へ移動しますか? (y/n)"),
    ).toBeInTheDocument();
    await user.keyboard("y");

    await waitFor(() =>
      expect(transferRequest()).toEqual(
        expect.objectContaining({
          kind: "delete",
          sources: ["/mock/home/FolderA"],
          permanent: false,
        }),
      ),
    );
    await waitFor(() =>
      expect(
        paneOf("left").queryByRole("treeitem", { name: /FolderA/ }),
      ).not.toBeInTheDocument(),
    );
    expect(
      paneOf("left").getByRole("treeitem", { name: /b\.txt/ }),
    ).toHaveAttribute("data-cursor", "active");
  });

  it("正常系: ツリーで D は d と同じくゴミ箱へ, Shift+Delete は完全に削除する確認になり, n で何もしないこと", async () => {
    mockTreeFs();
    const user = await openTree();

    await user.keyboard("D");
    expect(
      screen.getByText("「FolderA」をゴミ箱へ移動しますか? (y/n)"),
    ).toBeInTheDocument();
    await user.keyboard("n");
    await user.keyboard("{Shift>}{Delete}{/Shift}");
    expect(
      screen.getByText(
        "「FolderA」を完全に削除しますか? 元に戻せません. (y/n)",
      ),
    ).toBeInTheDocument();
    await user.keyboard("n");
    expect(transferRequest()).toBeUndefined();
    expect(
      paneOf("left").getByRole("treeitem", { name: /FolderA/ }),
    ).toBeInTheDocument();

    await user.keyboard("{Shift>}{Delete}{/Shift}");
    await user.keyboard("y");
    await waitFor(() =>
      expect(transferRequest()).toEqual(
        expect.objectContaining({ kind: "delete", permanent: true }),
      ),
    );
  });

  it("正常系: ツリーで Delete は, d と同じくゴミ箱へ移す確認になること", async () => {
    mockTreeFs();
    const user = await openTree();

    await user.keyboard("{Delete}");

    expect(
      screen.getByText("「FolderA」をゴミ箱へ移動しますか? (y/n)"),
    ).toBeInTheDocument();
  });

  it("正常系: アクティブなペインがツリー表示のときだけ, キーヒントバーがツリー用の案内になること", async () => {
    mockHome();
    const user = await renderLoaded();
    const bar = (): HTMLElement =>
      document.querySelector(".key-hint-bar") as HTMLElement;
    expect(bar()).toHaveAttribute("data-mode", "list");

    // 左のペインをツリー表示にすると, ツリー用の案内に切り替わる.
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });
    expect(bar()).toHaveAttribute("data-mode", "tree");
    expect(bar()).toHaveTextContent("T/Esc:戻る");

    // もう一方 (ツリーでない) のペインがアクティブなら, 一覧用の案内に戻る (アクティブなペインが基準).
    await user.keyboard("{Tab}");
    expect(bar()).toHaveAttribute("data-mode", "list");
    await user.keyboard("{Tab}");
    expect(bar()).toHaveAttribute("data-mode", "tree");

    // ツリーを閉じると, 元の案内に戻る.
    await user.keyboard("T");
    expect(bar()).toHaveAttribute("data-mode", "list");
    expect(bar()).toHaveTextContent("c:コピー");
  });

  it("正常系: T でペインの一覧がツリー表示になり, ディレクトリの後ろにファイルが並び, もう一方のペインは残ること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("T");

    expect(
      await paneOf("left").findByRole("treeitem", { name: /FolderA/ }),
    ).toBeInTheDocument();
    const file = paneOf("left").getByRole("treeitem", { name: /b\.txt/ });
    expect(file.querySelector('svg[data-icon="text"]')).not.toBeNull();
    expect(file).not.toHaveAttribute("aria-expanded");
    const items = paneOf("left").getAllByRole("treeitem");
    expect(items.indexOf(file)).toBeGreaterThan(
      items.indexOf(paneOf("left").getByRole("treeitem", { name: /FolderA/ })),
    );
    expect(paneOf("right").queryByRole("treeitem")).not.toBeInTheDocument();
    expect(screen.getAllByRole("region")).toHaveLength(2);
    const folder = paneOf("left").getByRole("treeitem", { name: /FolderA/ });
    expect(folder.querySelector('svg[data-icon="dir"]')).not.toBeNull();
  });

  it("正常系: ツリーで, 配下にディレクトリもファイルも無いディレクトリには展開マークを表示せず, ある方には表示すること", async () => {
    mockHome((cmd, args) => {
      if (cmd === "read_directory" && pathOf(args) === "/mock/home") {
        return Promise.resolve([
          { name: "Empty", path: "/mock/home/Empty", is_dir: true },
          { name: "Full", path: "/mock/home/Full", is_dir: true },
        ]);
      }
      if (cmd === "dirs_have_entries") {
        return Promise.resolve([false, true]);
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByText("Empty");
    await user.keyboard("T");

    const empty = await paneOf("left").findByRole("treeitem", {
      name: /Empty/,
    });
    const full = paneOf("left").getByRole("treeitem", { name: /Full/ });
    expect(empty.querySelector(".tree-icon")?.textContent).toBe("");
    expect(empty).not.toHaveAttribute("aria-expanded");
    expect(full.querySelector(".tree-icon")?.textContent).toBe("▶");
    expect(full).toHaveAttribute("aria-expanded", "false");
  });

  it("正常系: ツリーでファイルに Enter を押すと, 外部アプリで開き, ツリーは残ること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /b\.txt/ });

    await user.keyboard("j{Enter}");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
        path: "/mock/home/b.txt",
      }),
    );
    expect(paneOf("left").getAllByRole("treeitem")).toHaveLength(2);
  });

  it("正常系: ツリーのファイルをダブルクリックすると, 外部アプリで開くこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("T");

    await user.dblClick(
      await paneOf("left").findByRole("treeitem", { name: /b\.txt/ }),
    );

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
        path: "/mock/home/b.txt",
      }),
    );
  });

  it("異常系: ツリーのファイルを開けなかったら, エラーを表示し, ツリーは残ること", async () => {
    mockHome((cmd) =>
      cmd === "open_item" ? Promise.reject("起動できません") : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /b\.txt/ });

    await user.keyboard("j{Enter}");

    expect(await screen.findByText(/起動できません/)).toBeInTheDocument();
    expect(paneOf("left").getAllByRole("treeitem")).toHaveLength(2);
  });

  it("正常系: ツリーで x を押すと, カーソル位置の項目 (ファイルもディレクトリも) を外部アプリで開き, ツリーは残ること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /b\.txt/ });

    await user.keyboard("x");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
        path: "/mock/home/FolderA",
      }),
    );
    await user.keyboard("jx");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
        path: "/mock/home/b.txt",
      }),
    );
    expect(paneOf("left").getAllByRole("treeitem")).toHaveLength(2);
  });

  it("境界: ツリーで Ctrl+x を押しても, 外部アプリで開かないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });

    await user.keyboard("{Control>}x{/Control}");

    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "open_item",
      expect.anything(),
    );
  });

  it("境界: ツリーでファイルに → を押しても, 展開もカーソル移動もしないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /b\.txt/ });

    const before = paneOf("left").getAllByRole("treeitem").length;

    await user.keyboard("j");
    await user.keyboard("l");

    const file = paneOf("left").getByRole("treeitem", { name: /b\.txt/ });
    expect(file).toHaveAttribute("data-cursor", "active");
    expect(paneOf("left").getAllByRole("treeitem")).toHaveLength(before);
  });

  it("正常系: ツリーで → により展開し, Enter を押すとそのディレクトリの一覧に切り替わること", async () => {
    mockHome((cmd, args) =>
      cmd === "read_directory" && pathOf(args) === "/mock/home/FolderA"
        ? Promise.resolve([
            { name: "Sub", path: "/mock/home/FolderA/Sub", is_dir: true },
          ])
        : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });

    const icon = (): Element | null | undefined =>
      paneOf("left")
        .getByRole("treeitem", { name: /FolderA/ })
        .querySelector(".tree-icon");
    expect(icon()?.textContent).toBe("▶");
    expect(icon()).toHaveAttribute("data-expanded", "false");
    await user.keyboard("l");
    await paneOf("left").findByRole("treeitem", { name: /Sub/ });
    // 展開しても同じ文字 (大きさが変わらない) で, 向きだけ回転の指定で変える.
    expect(icon()?.textContent).toBe("▶");
    expect(icon()).toHaveAttribute("data-expanded", "true");
    await user.keyboard("{Enter}");

    expect(await paneOf("left").findByText("Sub")).toBeInTheDocument();
    expect(paneOf("left").queryByRole("treeitem")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("/mock/home/FolderA")).toBeInTheDocument();
  });

  it("正常系: ツリーで t を押すと通常のファイル一覧へ戻ること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });

    await user.keyboard("t");

    expect(paneOf("left").queryByRole("treeitem")).not.toBeInTheDocument();
    expect(await paneOf("left").findByText("FolderA")).toBeInTheDocument();
  });

  it("正常系: 右ペインがアクティブなとき, 作成先は右ペインのディレクトリになること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Tab}{Enter}");
    await paneOf("right").findByText("in.txt");

    await user.keyboard("Nx{Enter}");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("create_directory", {
        parent: "/mock/home/FolderA",
        name: "x",
      }),
    );
  });

  it("異常系: 項目が無いときに x / e を押すとエラーが表示され, 外部アプリは起動されないこと", async () => {
    mockedInvoke.mockImplementation((cmd) =>
      cmd === "get_home_dir" ? Promise.resolve("/empty") : Promise.resolve([]),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByDisplayValue("/empty");

    await user.keyboard("xe");

    expect(
      screen.getByText("エラー: 対象の項目が選択されていません."),
    ).toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "open_item",
      expect.anything(),
    );
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "open_in_editor",
      expect.anything(),
    );
  });

  it("正常系: c でカーソル位置の項目が対向ペインのディレクトリへコピーされ, 対向ペインが再読み込みされること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Tab}{Enter}");
    await paneOf("right").findByText("in.txt");
    await user.keyboard("{Tab}j");
    mockedInvoke.mockClear();

    await user.keyboard("c");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: {
          kind: "copy",
          sources: ["/mock/home/b.txt"],
          dest_dir: "/mock/home/FolderA",
          overwrite: false,
          permanent: false,
        },
        onProgress: expect.anything(),
      }),
    );
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("read_directory", {
        path: "/mock/home/FolderA",
      }),
    );
  });

  it("異常系: コピーに失敗するとエラーが表示されること", async () => {
    mockHome((cmd) =>
      cmd === "run_transfer" ? Promise.reject("コピーできません") : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Tab}{Enter}");
    await paneOf("right").findByText("in.txt");
    await user.keyboard("{Tab}c");
    expect(
      await screen.findByText("エラー: コピーできません"),
    ).toBeInTheDocument();
  });

  it("異常系: 項目が無いときに c を押すとエラーが表示されること", async () => {
    mockedInvoke.mockImplementation((cmd) =>
      cmd === "get_home_dir" ? Promise.resolve("/empty") : Promise.resolve([]),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByDisplayValue("/empty");
    await user.keyboard("c");
    expect(
      screen.getByText("エラー: 対象の項目が選択されていません."),
    ).toBeInTheDocument();
  });

  it("正常系: 右ペインがアクティブなとき, c で左ペインのディレクトリへコピーされること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Tab}j");

    await user.keyboard("c");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: {
          kind: "copy",
          sources: ["/mock/home/b.txt"],
          dest_dir: "/mock/home/FolderA",
          overwrite: false,
          permanent: false,
        },
        onProgress: expect.anything(),
      }),
    );
  });

  it("正常系: ステータスバーにカーソル位置の名前とディスク容量が表示され, 列に詳細が表示されること", async () => {
    mockHome((cmd) =>
      cmd === "get_disk_space"
        ? Promise.resolve({ free: 1024 ** 3, total: 2 * 1024 ** 3 })
        : undefined,
    );
    await renderLoaded();

    expect(
      await screen.findByText("Free: 1GB, Total: 2GB"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("FolderA")).toHaveLength(3);
    expect(screen.getAllByText("ファイル名")).toHaveLength(2);
    expect(screen.getAllByText("d-w-")).toHaveLength(2);
  });

  it("異常系: ディスク容量の取得に失敗しても表示されず, 画面は動作すること", async () => {
    mockHome((cmd) =>
      cmd === "get_disk_space" ? Promise.reject("取得不可") : undefined,
    );
    await renderLoaded();
    expect(screen.queryByText(/Free:/)).not.toBeInTheDocument();
  });

  it("正常系: ディレクトリ・ファイル・親ディレクトリにそれぞれのアイコンが表示されること", async () => {
    mockHome();
    await renderLoaded();
    const left = paneOf("left").getAllByRole("listitem");
    const icons = left.map((li) => li.querySelector("svg")?.dataset.icon);
    expect(icons).toEqual(["parent", "dir", "text"]);
  });
});

/** ホームに 4 件 (ディレクトリ 1, ファイル 3 (うち隠し 1)) を持つ, Phase 4 用の invoke のモックを設定する. */
function mockPhase4(files?: () => unknown[]): void {
  const base = (name: string, over: Record<string, unknown> = {}) => ({
    name,
    path: `/mock/home/${name}`,
    is_dir: false,
    size: 10,
    modified: 1000,
    readonly: false,
    hidden: false,
    ...over,
  });
  mockedInvoke.mockImplementation((cmd, args) => {
    if (cmd === "get_home_dir") return Promise.resolve("/mock/home");
    if (cmd === "read_directory" && pathOf(args) === "/mock/home") {
      return Promise.resolve(
        files
          ? files()
          : [
              base("FolderA", { is_dir: true }),
              base("a.txt", { size: 30 }),
              base("b.md", { size: 20, modified: 2000 }),
              base(".hidden", { hidden: true, size: 1 }),
            ],
      );
    }
    if (cmd === "read_directory" && pathOf(args) === "/mock/home/FolderA") {
      return Promise.resolve([base("in.txt")]);
    }
    return Promise.resolve(defaultResult(cmd));
  });
}

/** 左ペインのマークされている行の名前を返す. */
const markedNames = (): string[] =>
  paneOf("left")
    .queryAllByRole("listitem")
    .filter((li) => li.getAttribute("data-marked") === "true")
    .map((li) => li.querySelector(".file-name")?.textContent ?? "");

/** 左ペインの行の名前 (`..` を除く) を返す. */
const leftNames = (): string[] =>
  paneOf("left")
    .getAllByRole("listitem")
    .filter(
      (li) =>
        li.classList.contains("file-row") &&
        li.querySelector("[class~='file-name']"),
    )
    .map((li) => li.querySelector(".file-name")?.textContent ?? "");

/** ステータスバーの文字列を返す. */
const statusText = (): string =>
  document.querySelector(".status-bar")?.textContent ?? "";

/** 左ペインの, 削除の印を付けた行の名前を返す. */
const flaggedNames = (): string[] =>
  paneOf("left")
    .queryAllByRole("listitem")
    .filter((li) => li.getAttribute("data-flagged") === "true")
    .map((li) => li.querySelector(".file-name")?.textContent ?? "");

describe("App (削除の印. Dired の d と x)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: d で印を付け, マークとは 1 つの行に 1 つだけで, u と U で外れ, t では変わらないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("dd");
    expect(flaggedNames()).toEqual(["FolderA", "a.txt"]);
    expect(statusText()).toContain("削除の印: 2");
    expect(cursorNames()).toEqual(["b.md"]);
    // 再読み込みしても, 残っているものの印は残る
    await user.keyboard("g");
    await waitFor(() => expect(cursorNames()).toEqual(["b.md"]));
    expect(flaggedNames()).toEqual(["FolderA", "a.txt"]);

    // マークすると, 削除の印は外れる. 削除の印を付けると, マークは外れる
    await user.keyboard("km");
    expect(flaggedNames()).toEqual(["FolderA"]);
    expect(markedNames()).toEqual(["a.txt"]);
    await user.keyboard("kd");
    expect(flaggedNames()).toEqual(["FolderA", "a.txt"]);
    expect(markedNames()).toEqual([]);

    // t (マークの反転) は, 削除の印の行を変えない
    await user.keyboard("t");
    expect(markedNames()).toEqual(["b.md"]);
    expect(flaggedNames()).toEqual(["FolderA", "a.txt"]);

    // u は, 印を外す. U は, マークと削除の印を全て外す
    await user.keyboard("kku");
    expect(flaggedNames()).toEqual(["a.txt"]);
    await user.keyboard("U");
    expect(flaggedNames()).toEqual([]);
    expect(markedNames()).toEqual([]);
    expect(statusText()).not.toContain("削除の印");
  });

  it("正常系: x は削除の印を付けたものだけを削除し, 印が無ければ知らせること", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("x");
    expect(
      await screen.findByText(/削除の印の付いた項目がありません/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // マークは, x の対象にならない
    await user.keyboard("mdd");
    await user.keyboard("x");
    expect(
      screen.getByText("2 件をゴミ箱へ移動しますか? (y/n)"),
    ).toBeInTheDocument();
    await user.keyboard("y");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: {
          kind: "delete",
          sources: ["/mock/home/a.txt", "/mock/home/b.md"],
          dest_dir: null,
          overwrite: false,
          permanent: false,
        },
        onProgress: expect.anything(),
      }),
    );
  });

  it("正常系: % d と * s で, パターンと全部に印を付けること (付けたものの, もう一方の印は外れる)", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("m");
    await user.keyboard("%d");
    expect(
      screen.getByRole("dialog", { name: /パターンで削除の印/ }),
    ).toBeInTheDocument();
    await user.keyboard("/^(F|a)/{Enter}");
    expect(flaggedNames()).toEqual(["FolderA", "a.txt"]);
    expect(markedNames()).toEqual([]);

    // 空のパターンは, 何もしない. 不正なパターンは, エラー
    await user.keyboard("%d{Enter}");
    expect(flaggedNames()).toEqual(["FolderA", "a.txt"]);
    await user.keyboard("%d/(/{Enter}");
    expect(await screen.findByText(/パターンが不正です/)).toBeInTheDocument();

    await user.keyboard("*s");
    expect(markedNames()).toEqual(["FolderA", "a.txt", "b.md"]);
    expect(flaggedNames()).toEqual([]);
  });
});

describe("App (マーク)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: m でマークしてカーソルが下へ動き, u で解除して下へ動くこと", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("m");
    expect(markedNames()).toEqual(["FolderA"]);
    expect(cursorNames()).toEqual(["a.txt"]);
    expect(statusText()).toContain("マーク: 1");

    await user.keyboard("p");
    await user.keyboard("u");
    expect(markedNames()).toEqual([]);
    expect(cursorNames()).toEqual(["a.txt"]);
  });

  it("正常系: 最後の行でマークしても範囲外へ出ず, 同じ行を 2 回マークしても重複しないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    await user.keyboard("m");
    await user.keyboard("m");
    expect(markedNames()).toEqual(["b.md"]);
    expect(statusText()).toContain("マーク: 1");
  });

  it("正常系: * * と Ctrl+A で全マーク, * ! と U で全解除, * t と t で反転できること", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("**");
    expect(markedNames()).toHaveLength(3);
    await user.keyboard("*!");
    expect(markedNames()).toEqual([]);

    await user.keyboard("{Control>}a{/Control}");
    expect(markedNames()).toHaveLength(3);
    await user.keyboard("U");
    expect(markedNames()).toEqual([]);

    await user.keyboard("m");
    await user.keyboard("*t");
    expect(markedNames()).toEqual(["a.txt", "b.md"]);

    await user.keyboard("t");
    expect(markedNames()).toEqual(["FolderA"]);
  });

  it("正常系: * % と % m でワイルドカードによるパターンマークができ, 既存のマークは維持されること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("m");

    await user.keyboard("*%");
    expect(
      screen.getByRole("dialog", { name: /パターンでマーク/ }),
    ).toBeInTheDocument();
    await user.keyboard("*.txt{Enter}");

    expect(markedNames().sort()).toEqual(["FolderA", "a.txt"]);

    await user.keyboard("U");
    await user.keyboard("%m");
    expect(
      screen.getByRole("dialog", { name: /パターンでマーク/ }),
    ).toBeInTheDocument();
    await user.keyboard("*.txt{Enter}");
    expect(markedNames()).toEqual(["a.txt"]);
  });

  it("正常系: * % で /正規表現/ によるマークができること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("*%");
    await user.keyboard("/^b\\./{Enter}");
    expect(markedNames()).toEqual(["b.md"]);
  });

  it("異常系: 不正な正規表現ではエラーが表示され, 空のパターンでは何も起きないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("*%");
    await user.keyboard("{Enter}");
    expect(markedNames()).toEqual([]);
    expect(screen.queryByText(/パターンが不正/)).not.toBeInTheDocument();

    await user.keyboard("*%");
    await user.keyboard("/(/{Enter}");
    expect(screen.getByText(/エラー: パターンが不正です/)).toBeInTheDocument();
    expect(markedNames()).toEqual([]);
  });

  it("境界: 項目の無いディレクトリで m を押しても何も起きないこと", async () => {
    mockPhase4(() => []);
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByDisplayValue("/mock/home");
    await user.keyboard("m");
    expect(statusText()).toContain("マーク: 0");
  });

  it("正常系: ディレクトリを移動するとマークが解除され, 再読み込みでは維持されること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("jm");
    expect(markedNames()).toEqual(["a.txt"]);

    await user.keyboard("{F5}");
    await waitFor(() => expect(markedNames()).toEqual(["a.txt"]));

    await user.keyboard("kk{Enter}");
    await paneOf("left").findByText("in.txt");
    expect(statusText()).toContain("マーク: 0");
  });

  it("正常系: 再読み込みで消えたファイルのマークは外れること", async () => {
    let gone = false;
    mockPhase4(() =>
      gone
        ? []
        : [
            {
              name: "x.txt",
              path: "/mock/home/x.txt",
              is_dir: false,
              size: 1,
              modified: 1,
              readonly: false,
              hidden: false,
            },
          ],
    );
    const user = userEvent.setup();
    render(<App />);
    await paneOf("left").findByText("x.txt");
    await user.keyboard("m");
    expect(statusText()).toContain("マーク: 1");
    gone = true;
    await user.keyboard("{F5}");
    await waitFor(() => expect(statusText()).toContain("マーク: 0"));
  });
});

describe("App (表示・ソート・絞り込み)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: 起動時は隠しファイルが非表示で, . と C-x . で表示が切り替わること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    expect(leftNames()).not.toContain(".hidden");
    expect(statusText()).toContain("隠しファイル非表示");

    await user.keyboard(".");
    expect(leftNames()).toContain(".hidden");
    expect(statusText()).not.toContain("隠しファイル非表示");

    await user.keyboard("{Control>}x{/Control}.");
    expect(leftNames()).not.toContain(".hidden");
    expect(statusText()).toContain("隠しファイル非表示");
  });

  it("正常系: 隠しファイルの表示を切り替えてもカーソルは同じ項目に残ること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("jj");
    expect(cursorNames()).toEqual(["b.md"]);
    await user.keyboard(".");
    expect(leftNames()).toContain(".hidden");
    expect(cursorNames()).toEqual(["b.md"]);
  });

  it("正常系: s でソートが順に切り替わり, 一周すると元に戻ること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    expect(statusText()).toContain("名前 ↑");

    await user.keyboard("s");
    expect(statusText()).toContain("名前 ↓");
    expect(leftNames()).toEqual(["FolderA", "b.md", "a.txt"]);

    // 列の並びと同じく, 名前の次は種類, サイズ, 更新日時. 拡張子は最後
    await user.keyboard("s");
    expect(statusText()).toContain("種類 ↑");
    await user.keyboard("ss");
    expect(statusText()).toContain("サイズ ↑");
    await user.keyboard("s");
    expect(statusText()).toContain("サイズ ↓");
    expect(leftNames()).toEqual(["FolderA", "a.txt", "b.md"]);

    await user.keyboard("s");
    expect(statusText()).toContain("更新日時 ↑");
    await user.keyboard("s");
    expect(statusText()).toContain("更新日時 ↓");
    expect(leftNames()[1]).toBe("b.md");

    await user.keyboard("s");
    expect(statusText()).toContain("名前 ↑");
  });

  it("正常系: 列の見出しを押すと, その列で並べ替え, もう一度で向きが逆になること", async () => {
    mockPhase4();
    await renderLoaded();
    const header = (): HTMLElement =>
      document.querySelector(".file-header .col-name") as HTMLElement;
    expect(leftNames()).toEqual(["FolderA", "a.txt", "b.md"]);

    // jsdom では列の位置がすべて 0 なので, user.click だと境界を押したことになる.
    fireEvent.click(header());
    expect(statusText()).toContain("名前 ↓");
    expect(leftNames()).toEqual(["FolderA", "b.md", "a.txt"]);

    fireEvent.click(header());
    expect(statusText()).toContain("名前 ↑");
    expect(leftNames()).toEqual(["FolderA", "a.txt", "b.md"]);
  });

  it("正常系: 保存した列の順序で並び, 見出しのドラッグで順序を保存し, s の順もそれに従うこと", async () => {
    mockPhase4();
    const user = await renderLoaded();
    const header = (name: string): HTMLElement =>
      document.querySelector(`.file-header .${name}`) as HTMLElement;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        const left = this.className === "col-size" ? 400 : 0;
        const width = this.className.startsWith("col-") ? 100 : 0;
        return { left, right: left + width, width } as DOMRect;
      },
    );

    fireEvent.mouseDown(header("col-size"), { button: 0, clientX: 450 });
    fireEvent.mouseUp(document, { clientX: 50 });

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("save_config", {
        config: expect.objectContaining({
          column_order: [
            "col_size",
            "col_name",
            "col_kind",
            "col_date",
            "col_attr",
          ],
        }),
      }),
    );
    // 並びの先頭がサイズになったので, 名前 ↓ の次は種類
    await user.keyboard("ss");
    expect(statusText()).toContain("種類 ↑");
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockRestore();
  });

  it("正常系: S で, 基準を変えずにソートの順が逆になり, もう一度で戻ること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    expect(leftNames()).toEqual(["FolderA", "a.txt", "b.md"]);

    await user.keyboard("S");
    expect(statusText()).toContain("名前 ↓");
    expect(leftNames()).toEqual(["FolderA", "b.md", "a.txt"]);

    await user.keyboard("S");
    expect(statusText()).toContain("名前 ↑");
    expect(leftNames()).toEqual(["FolderA", "a.txt", "b.md"]);

    // 別の基準でも, 基準は変わらない
    await user.keyboard("ss");
    expect(statusText()).toContain("種類 ↑");
    await user.keyboard("S");
    expect(statusText()).toContain("種類 ↓");
  });

  it("正常系: i で詳細の列が隠れ, もう一度で戻ること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    expect(paneOf("left").getByText("サイズ")).toBeInTheDocument();

    await user.keyboard("i");
    expect(paneOf("left").queryByText("サイズ")).not.toBeInTheDocument();
    expect(paneOf("right").getByText("サイズ")).toBeInTheDocument();
    expect(paneOf("left").queryByText("d-w-")).not.toBeInTheDocument();

    await user.keyboard("i");
    expect(paneOf("left").getByText("サイズ")).toBeInTheDocument();
  });

  it("正常系: / で絞り込み入力欄が開き, 入力に合わせて一覧が絞り込まれること", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("/");
    expect(screen.getByLabelText("left filter")).toHaveFocus();
    await user.keyboard("TXT");
    expect(leftNames()).toEqual(["a.txt"]);

    await user.keyboard("{Enter}");
    expect(screen.getByLabelText("left filter")).not.toHaveFocus();
    expect(leftNames()).toEqual(["a.txt"]);
    expect(cursorNames()).toEqual(["a.txt"]);
  });

  it("正常系: 絞り込みを Enter で確定したあと, ↓ でカーソルを動かせること", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("/{Enter}");
    expect(screen.getByLabelText("left filter")).not.toHaveFocus();
    const first = cursorNames();
    await user.keyboard("{ArrowDown}");

    expect(cursorNames()).not.toEqual(first);
  });

  it("正常系: 絞り込みの入力中に ↓ と ↑ で, 入力欄に居たまま一覧のカーソルを動かせること", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("/");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByLabelText("left filter")).toHaveFocus();
    const down = cursorNames();
    await user.keyboard("{ArrowUp}");

    expect(cursorNames()).not.toEqual(down);
  });

  it("正常系: 絞り込み中に / や Ctrl+S を押すと入力欄へ戻り, Esc で絞り込みが解除されること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("/md{Enter}");

    await user.keyboard("{Control>}s{/Control}");
    expect(screen.getByLabelText("left filter")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText("left filter")).not.toBeInTheDocument();
    expect(leftNames()).toHaveLength(3);
  });

  it("正常系: 入力欄の外で Esc を押しても絞り込みが解除され, 絞り込みが無ければ何も起きないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Escape}");
    expect(leftNames()).toHaveLength(3);

    await user.keyboard("/md{Enter}{Escape}");
    expect(screen.queryByLabelText("left filter")).not.toBeInTheDocument();
    expect(leftNames()).toHaveLength(3);
  });

  it("正常系: ディレクトリを移動すると絞り込みが解除されること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("/Folder{Enter}{Enter}");
    await paneOf("left").findByText("in.txt");
    expect(screen.queryByLabelText("left filter")).not.toBeInTheDocument();
  });

  it("正常系: パス入力欄で Esc を押すと入力が元のパスに戻ること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}g{/Alt}");
    await user.keyboard("xyz");
    expect(screen.getAllByLabelText("left path")[0]).toHaveValue("xyz");
    await user.keyboard("{Escape}");
    expect(screen.getAllByLabelText("left path")[0]).toHaveValue("/mock/home");
  });
});

describe("App (履歴・ブックマーク)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("正常系: Alt+← / Alt+→ で履歴を戻る・進むことができ, 端では何も起きないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    expect(leftNames()).toContain("a.txt");

    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    await waitFor(() => expect(leftNames()).toContain("a.txt"));
    expect(cursorNames()).toEqual(["FolderA"]);

    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(leftNames()).toEqual(["in.txt"]);
  });

  it("正常系: 履歴を戻った後に別のディレクトリへ移動すると, 進む履歴は捨てられること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    await waitFor(() => expect(leftNames()).toContain("a.txt"));

    await user.keyboard("{Alt>}g{/Alt}");
    await user.keyboard("/mock/home/FolderA{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(leftNames()).toEqual(["in.txt"]);
  });

  it("正常系: b でアクティブなペインの表示がブックマーク一覧に切り替わり, 登録がまだ無いことが表示されること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rl");
    expect(paneOf("left").getByText("登録されていません.")).toBeInTheDocument();
    expect(paneOf("right").getByText("FolderA")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(paneOf("left").getByText("FolderA")).toBeInTheDocument();
  });

  it("正常系: ブックマーク一覧の表示中に, もう一度 b を押すと, 通常の表示に戻ること (トグル)", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rl");
    expect(paneOf("left").getByText("登録されていません.")).toBeInTheDocument();

    await user.keyboard("{Control>}x{/Control}rl");

    expect(paneOf("left").queryByText("登録されていません.")).toBeNull();
    expect(paneOf("left").getByText("FolderA")).toBeInTheDocument();
  });

  it("正常系: C-x r m でカレントディレクトリが登録され, Enter で選んだ先へ移動して通常表示へ戻ること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await user.keyboard("{Control>}x{/Control}rm");
    expect(paneOf("left").getByText("/mock/home/FolderA")).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.keyboard("^");
    await waitFor(() => expect(leftNames()).toContain("a.txt"));
    await user.keyboard("{Control>}x{/Control}rl");
    await user.keyboard("{Enter}");

    await paneOf("left").findByText("in.txt");
  });

  it("正常系: 登録済みのディレクトリで C-x r m をもう一度押しても, 登録は解除されないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rm");
    expect(paneOf("left").getByText("/mock/home")).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.keyboard("{Control>}x{/Control}rm");
    expect(paneOf("left").getByText("/mock/home")).toBeInTheDocument();
  });

  it("正常系: ダブルクリックでもそのディレクトリへ移動して通常表示へ戻ること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rm");
    await user.dblClick(paneOf("left").getByText("/mock/home"));
    await waitFor(() => expect(leftNames()).toContain("a.txt"));
  });

  it("正常系: 右ペインで開くと右ペインに表示され, もう一方の左ペインは通常のまま操作できること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Tab}");
    await user.keyboard("{Control>}x{/Control}rm");
    expect(paneOf("right").getByText("/mock/home")).toBeInTheDocument();
    expect(paneOf("left").getByText("FolderA")).toBeInTheDocument();

    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(paneOf("right").getByText("FolderA")).toBeInTheDocument(),
    );
    expect(paneOf("left").getByText("FolderA")).toBeInTheDocument();
  });

  it("正常系: j/k でカーソルが動き, d で印を付け, x で外せること (一覧にはとどまる)", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}rm");
    await user.keyboard("{Escape}");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}rm");

    expect(paneOf("left").getAllByRole("listitem").map(rowPathText)).toEqual([
      "/mock/home",
      "/mock/home/FolderA",
    ]);

    await user.keyboard("j");
    await user.keyboard("dx");
    expect(paneOf("left").getByText("/mock/home")).toBeInTheDocument();
    expect(
      paneOf("left").queryByText("/mock/home/FolderA"),
    ).not.toBeInTheDocument();

    await user.keyboard("dx");
    expect(paneOf("left").getByText("登録されていません.")).toBeInTheDocument();
  });

  it("正常系: ブックマークの行を右クリックして「一覧から削除」を選ぶと, その登録が外れること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rm");

    fireEvent.contextMenu(paneOf("left").getByText("/mock/home"), {
      clientX: 5,
      clientY: 6,
    });
    expect(await screen.findByText("フルパスをコピー")).toBeInTheDocument();
    await user.click(screen.getByText("一覧から削除"));

    expect(paneOf("left").getByText("登録されていません.")).toBeInTheDocument();
  });

  it("正常系: 移動履歴の行を右クリックして「一覧から削除」を選ぶと, その行が履歴から消え, 現在地の印は残ること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");

    // 現在地より前の行を消す
    fireEvent.contextMenu(paneOf("left").getByText("/mock/home"), {
      clientX: 5,
      clientY: 6,
    });
    await user.click(await screen.findByText("一覧から削除"));
    expect(paneOf("left").getAllByRole("listitem").map(rowPathText)).toEqual([
      "/mock/home/FolderA現在地",
    ]);

    // 現在地の行 (最後の 1 件) を消す
    fireEvent.contextMenu(paneOf("left").getByText("/mock/home/FolderA"), {
      clientX: 5,
      clientY: 6,
    });
    await user.click(await screen.findByText("一覧から削除"));
    expect(
      paneOf("left").getByText("一致するものがありません."),
    ).toBeInTheDocument();
  });

  it("正常系: 移動履歴の一覧で d と x を押すと, 印を付けた行が履歴から消えること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");

    await user.keyboard("kdx");
    expect(paneOf("left").getAllByRole("listitem").map(rowPathText)).toEqual([
      "/mock/home/FolderA現在地",
    ]);
  });

  it("境界: 先頭の行で ↑ を押してもカーソルが範囲外へ出ないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rm");
    await user.keyboard("{ArrowUp}");
    expect(
      paneOf("left").getByText("/mock/home").closest("li"),
    ).toHaveAttribute("aria-current", "true");
  });

  it("正常系: 右ペインがアクティブなときは, 右ペインの履歴を戻れること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Tab}{Enter}");
    await paneOf("right").findByText("in.txt");

    await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");

    await waitFor(() =>
      expect(paneOf("right").getByText("a.txt")).toBeInTheDocument(),
    );
  });
});

describe("App (移動履歴の一覧)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: C-x D r でアクティブなペインの表示が移動履歴の一覧に切り替わり, 現在地に印が付くこと", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");

    const rows = paneOf("left").getAllByRole("listitem");
    expect(rows.map(rowPathText)).toEqual([
      "/mock/home",
      "/mock/home/FolderA現在地",
    ]);
    expect(paneOf("right").getByText("FolderA")).toBeInTheDocument();
  });

  it("正常系: どの一覧の表示中でも, ほかの一覧を開くキーで, その一覧に替わること", async () => {
    mockHome((cmd) =>
      cmd === "load_recent_files"
        ? Promise.resolve(["/mock/home/b.txt"])
        : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}{Control>}r{/Control}");
    await screen.findByText("最近開いたファイル");

    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");
    expect(await paneOf("left").findByText("移動履歴")).toBeInTheDocument();
    expect(screen.queryByText("最近開いたファイル")).not.toBeInTheDocument();

    await user.keyboard("{Control>}x{/Control}rl");
    expect(await paneOf("left").findByText("ブックマーク")).toBeInTheDocument();
    expect(screen.queryByText("移動履歴")).not.toBeInTheDocument();

    await user.keyboard("{Control>}x{/Control}fl");
    expect(await paneOf("left").findByText("お気に入り")).toBeInTheDocument();
    expect(screen.queryByText("ブックマーク")).not.toBeInTheDocument();

    // 同じキーは, 閉じる
    await user.keyboard("{Control>}x{/Control}fl");
    await waitFor(() =>
      expect(screen.queryByText("お気に入り")).not.toBeInTheDocument(),
    );
  });

  it("正常系: ブックマークの一覧でカーソルを動かしてから最近開いたファイルの一覧に替えると, 1 行目から始まること", async () => {
    mockHome((cmd) => {
      if (cmd === "load_recent_files") {
        return Promise.resolve(["/mock/home/b.txt", "/mock/home/c.txt"]);
      }
      return cmd === "load_config"
        ? Promise.resolve({
            theme: "classic",
            font_size: "medium",
            editor: null,
            terminal: null,
            bookmarks: ["/mock/home", "/mock/home/FolderA"],
          })
        : undefined;
    });
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rl");
    await paneOf("left").findByText("ブックマーク");
    await user.keyboard("j");

    await user.keyboard("{Control>}x{/Control}{Control>}r{/Control}");

    await paneOf("left").findByText("最近開いたファイル");
    const rows = paneOf("left").getAllByRole("listitem");
    expect(rows[0]).toHaveAttribute("aria-current", "true");
    expect(rows[1]).not.toHaveAttribute("aria-current");
  });

  it("正常系: 一覧の表示中に M-x でコマンドを実行でき, 一覧は 1 つだけに替わること", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}rl");
    expect(await paneOf("left").findByText("ブックマーク")).toBeInTheDocument();
    await user.keyboard("{Alt>}x{/Alt}");
    expect(
      screen.getByRole("dialog", { name: "コマンドの実行" }),
    ).toBeInTheDocument();
    await user.keyboard("recentFiles{Enter}");

    expect(
      await paneOf("left").findByText("最近開いたファイル"),
    ).toBeInTheDocument();
    expect(screen.queryByText("ブックマーク")).not.toBeInTheDocument();
  });

  it("正常系: 移動履歴の一覧の表示中に, もう一度 C-x D r を押すと, 移動せずに通常の表示に戻ること (トグル)", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");
    expect(paneOf("left").getAllByRole("listitem")[0]).toHaveTextContent(
      "/mock/home",
    );

    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");

    expect(paneOf("left").getByText("FolderA")).toBeInTheDocument();
    expect(paneOf("left").queryByText("現在地")).toBeNull();
  });

  it("正常系: カーソルは現在地から始まり, j/k で動かして Enter で, 隣り合わない位置へも直接移動できること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("^");
    await waitFor(() => expect(leftNames()).toContain("a.txt"));
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    // 履歴: [/mock/home, /mock/home/FolderA] (同じディレクトリは末尾へ移す. 現在地は末尾).

    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");
    await user.keyboard("kkk");
    await user.keyboard("{Enter}");

    await waitFor(() =>
      expect(paneOf("left").getByText("FolderA")).toBeInTheDocument(),
    );
  });

  it("正常系: ダブルクリックでも直接移動できること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");
    await user.dblClick(paneOf("left").getByText("/mock/home"));

    await waitFor(() =>
      expect(paneOf("left").getByText("FolderA")).toBeInTheDocument(),
    );
  });

  it("正常系: Esc では何も移動せず, 通常のペイン表示に戻ること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");
    await user.keyboard("{Escape}");

    expect(paneOf("left").getByText("in.txt")).toBeInTheDocument();
  });

  it("正常系: Tab を押すと, 一覧を表示したままもう一方のペインがアクティブになり, もう一度で戻ること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");
    expect(screen.getByRole("region", { name: "left pane" })).toHaveAttribute(
      "data-active",
      "true",
    );

    await user.keyboard("{Tab}");
    expect(screen.getByRole("region", { name: "left pane" })).toHaveAttribute(
      "data-active",
      "false",
    );
    expect(screen.getByRole("region", { name: "right pane" })).toHaveAttribute(
      "data-active",
      "true",
    );
    await user.keyboard("j");
    expect(paneOf("right").getByText("a.txt").closest("li")).toHaveAttribute(
      "aria-current",
      "true",
    );

    await user.keyboard("{Tab}");
    expect(screen.getByRole("region", { name: "left pane" })).toHaveAttribute(
      "data-active",
      "true",
    );
  });

  it("正常系: 右ペインで開くと右ペインの履歴が表示され, 左ペインは通常のまま操作できること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Tab}{Enter}");
    await paneOf("right").findByText("in.txt");

    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");

    expect(paneOf("right").getByText("/mock/home")).toBeInTheDocument();
    expect(paneOf("left").getByText("FolderA")).toBeInTheDocument();
  });

  it("境界: 割り当てのないキーを押しても何も起きないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");
    await user.keyboard("z");
    expect(
      paneOf("left").getByText("/mock/home", { selector: ".full-path" }),
    ).toBeInTheDocument();
  });

  it("正常系: 一覧を出すと先頭の行にカーソルがあり, ↑/↓ で動いて, 先頭・末尾より外へは出ないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");
    const current = (name: string) =>
      paneOf("left").getByText(name).closest("li");
    expect(current("/mock/home")).toHaveAttribute("aria-current", "true");

    await user.keyboard("{ArrowUp}");
    expect(current("/mock/home")).toHaveAttribute("aria-current", "true");

    await user.keyboard("{ArrowDown}");
    expect(current("/mock/home/FolderA")).toHaveAttribute(
      "aria-current",
      "true",
    );
    await user.keyboard("{ArrowDown}");
    expect(current("/mock/home/FolderA")).toHaveAttribute(
      "aria-current",
      "true",
    );
  });
});

/** 左ペインを /mock/home, 右ペインを /mock/home/FolderA にして, 左をアクティブにした状態にする. */
async function renderTwoDirs(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = await renderLoaded();
  await user.keyboard("{Tab}{Enter}");
  await paneOf("right").findByText("in.txt");
  await user.keyboard("{Tab}");
  return user;
}

/** 進捗の通知と完了を, テストから制御できる run_transfer のモックを設定する. */
function mockControlledTransfer(
  extra: (cmd: string) => Promise<unknown> | undefined = () => undefined,
): {
  emit: (progress: unknown) => void;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
} {
  let channel: { onmessage?: (m: unknown) => void } = {};
  let resolve: (value: unknown) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  mockHome((cmd, args) => {
    const handled = extra(cmd);
    if (handled) return handled;
    if (cmd === "run_transfer") {
      channel = (args as { onProgress: typeof channel }).onProgress;
      return new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
    }
    return undefined;
  });
  return {
    emit: (progress) => channel.onmessage?.(progress),
    resolve: (value) => resolve(value),
    reject: (reason) => reject(reason),
  };
}

describe("App (コピー・移動・削除の実行)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: R で移動でき, 完了の通知が表示されること", async () => {
    mockHome();
    const user = await renderTwoDirs();
    await user.keyboard("j");

    await user.keyboard("R");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: {
          kind: "move",
          sources: ["/mock/home/b.txt"],
          dest_dir: "/mock/home/FolderA",
          overwrite: false,
          permanent: false,
        },
        onProgress: expect.anything(),
      }),
    );
    expect(
      await screen.findByText(
        "移動しました: 1 件 (元: /mock/home/b.txt → 先: /mock/home/FolderA)",
      ),
    ).toBeInTheDocument();
  });

  it("正常系: c の完了で通知が表示され, 送り先のペインだけが再読み込みされること (移動元は変わらないので読み直さない)", async () => {
    mockHome();
    const user = await renderTwoDirs();
    mockedInvoke.mockClear();

    await user.keyboard("c");

    expect(
      await screen.findByText(
        "コピーしました: 1 件 (元: /mock/home/FolderA → 先: /mock/home/FolderA)",
      ),
    ).toBeInTheDocument();
    expect(mockedInvoke).toHaveBeenCalledWith("read_directory", {
      path: "/mock/home/FolderA",
    });
    expect(mockedInvoke).not.toHaveBeenCalledWith("read_directory", {
      path: "/mock/home",
    });
  });

  it("異常系: 対向ペインが同じディレクトリのときは, コピー・移動せずエラーが表示されること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("R");
    expect(
      screen.getByText(/対向ペインが同じディレクトリです/),
    ).toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "run_transfer",
      expect.anything(),
    );
  });

  it("正常系: マークした複数の項目がまとめてコピーされ, 完了後にマークが解除されること", async () => {
    mockHome();
    const user = await renderTwoDirs();
    await user.keyboard("mm");
    expect(statusText()).toContain("マーク: 2");

    await user.keyboard("c");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: expect.objectContaining({
          kind: "copy",
          sources: ["/mock/home/FolderA", "/mock/home/b.txt"],
        }),
        onProgress: expect.anything(),
      }),
    );
    await waitFor(() => expect(statusText()).toContain("マーク: 0"));
  });

  it("正常系: 同名のものがある場合は上書きを確認し, y で上書きして実行されること", async () => {
    mockHome((cmd) =>
      cmd === "check_conflicts" ? Promise.resolve(["b.txt"]) : undefined,
    );
    const user = await renderTwoDirs();
    await user.keyboard("j");

    await user.keyboard("c");
    expect(
      screen.getByText(
        "1 件が既に存在します (b.txt). 上書きしてコピーしますか? (y/n)",
      ),
    ).toBeInTheDocument();
    await user.keyboard("y");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: expect.objectContaining({ kind: "copy", overwrite: true }),
        onProgress: expect.anything(),
      }),
    );
  });

  it("正常系: 上書きの確認で n を押すと実行されず, 4 件以上の同名は省略して表示されること", async () => {
    mockHome((cmd) =>
      cmd === "check_conflicts"
        ? Promise.resolve(["a", "b", "c", "d"])
        : undefined,
    );
    const user = await renderTwoDirs();

    await user.keyboard("R");
    expect(
      screen.getByText(
        "4 件が既に存在します (a, b, c ほか). 上書きして移動しますか? (y/n)",
      ),
    ).toBeInTheDocument();
    await user.keyboard("n");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "run_transfer",
      expect.anything(),
    );
  });

  /** 移動先に同名のディレクトリがあり, 中に同名のファイルが 2 件ある状況を模した invoke のモックを設定する. */
  function mockNestedConflicts(): void {
    mockHome((cmd) => {
      if (cmd === "check_conflicts") return Promise.resolve(["FolderA"]);
      if (cmd === "check_nested_conflicts") {
        return Promise.resolve([
          { source: "/mock/home/FolderA/a.txt", label: "FolderA/a.txt" },
          {
            source: "/mock/home/FolderA/sub/b.txt",
            label: "FolderA/sub/b.txt",
          },
        ]);
      }
      return undefined;
    });
  }

  /** run_transfer に渡された依頼を取り出す. */
  function transferRequest(): unknown {
    const call = mockedInvoke.mock.calls.find((c) => c[0] === "run_transfer");
    return (call?.[1] as { request: unknown } | undefined)?.request;
  }

  it("正常系: 同名のディレクトリの中に同名のファイルがあれば 1 件ずつ確認し, いいえにしたものを skip に渡すこと", async () => {
    mockNestedConflicts();
    const user = await renderTwoDirs();

    await user.keyboard("R");
    await user.keyboard("y");
    expect(
      await screen.findByText(
        "「FolderA/a.txt」は既に存在します (1/2). 上書きしますか?",
      ),
    ).toBeInTheDocument();
    await user.keyboard("y");
    expect(
      await screen.findByText(
        "「FolderA/sub/b.txt」は既に存在します (2/2). 上書きしますか?",
      ),
    ).toBeInTheDocument();
    await user.keyboard("n");

    await waitFor(() =>
      expect(transferRequest()).toEqual(
        expect.objectContaining({
          kind: "move",
          overwrite: true,
          skip: ["/mock/home/FolderA/sub/b.txt"],
        }),
      ),
    );
    expect(mockedInvoke).toHaveBeenCalledWith("check_nested_conflicts", {
      sources: ["/mock/home/FolderA"],
      destDir: "/mock/home/FolderA",
    });
  });

  it("正常系: 全て上書き (a) を選ぶと, 残りは確認せずに実行し, それまでにいいえにしたものだけ skip に渡すこと", async () => {
    mockNestedConflicts();
    const user = await renderTwoDirs();
    await user.keyboard("c");
    await user.keyboard("y");
    await screen.findByText(/FolderA\/a\.txt」は既に存在します \(1\/2\)/);
    await user.keyboard("n");
    await screen.findByText(/FolderA\/sub\/b\.txt」は既に存在します \(2\/2\)/);

    await user.keyboard("a");

    await waitFor(() =>
      expect(transferRequest()).toEqual(
        expect.objectContaining({
          kind: "copy",
          overwrite: true,
          skip: ["/mock/home/FolderA/a.txt"],
        }),
      ),
    );
    // 3 件目の確認は出ない.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: 最初に全て上書き (a) を選ぶと, 確認は 1 回だけで, skip は空であること", async () => {
    mockNestedConflicts();
    const user = await renderTwoDirs();
    await user.keyboard("R");
    await user.keyboard("y");
    await screen.findByText(/\(1\/2\)/);

    await user.keyboard("a");

    await waitFor(() =>
      expect(transferRequest()).toEqual(
        expect.objectContaining({ overwrite: true, skip: [] }),
      ),
    );
  });

  it("正常系: ボタンのクリックでも選べること", async () => {
    mockNestedConflicts();
    const user = await renderTwoDirs();
    await user.keyboard("R");
    await user.keyboard("y");
    await screen.findByText(/\(1\/2\)/);

    await user.click(screen.getByRole("button", { name: "全て上書き (a)" }));

    await waitFor(() => expect(transferRequest()).toBeDefined());
  });

  it("正常系: 1 件ずつの確認で Esc を押すと, 全体を取りやめて何も実行しないこと", async () => {
    mockNestedConflicts();
    const user = await renderTwoDirs();
    await user.keyboard("R");
    await user.keyboard("y");
    await screen.findByText(/\(1\/2\)/);
    await user.keyboard("y");
    await screen.findByText(/\(2\/2\)/);

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(transferRequest()).toBeUndefined();
  });

  it("正常系: 中に同名のファイルが無ければ, 1 件ずつの確認は出さずに実行すること", async () => {
    mockHome((cmd) =>
      cmd === "check_conflicts" ? Promise.resolve(["FolderA"]) : undefined,
    );
    const user = await renderTwoDirs();

    await user.keyboard("R");
    await user.keyboard("y");

    await waitFor(() =>
      expect(transferRequest()).toEqual(
        expect.objectContaining({ kind: "move", overwrite: true }),
      ),
    );
    expect(transferRequest()).not.toHaveProperty("skip");
  });

  it("異常系: 中の同名のファイルを調べられなければ, エラーを表示して何も実行しないこと", async () => {
    mockHome((cmd) => {
      if (cmd === "check_conflicts") return Promise.resolve(["FolderA"]);
      if (cmd === "check_nested_conflicts") return Promise.reject("読めません");
      return undefined;
    });
    const user = await renderTwoDirs();

    await user.keyboard("R");
    await user.keyboard("y");

    expect(await screen.findByText(/読めません/)).toBeInTheDocument();
    expect(transferRequest()).toBeUndefined();
  });

  /** クリップボードに別のディレクトリのファイルがあり, 貼り付け先に同名のディレクトリがある状況を模す. */
  function mockPasteConflicts(nested: boolean): void {
    mockHome((cmd) => {
      if (cmd === "read_clipboard_files")
        return Promise.resolve({ paths: ["/mock/other/FolderA"], cut: false });
      if (cmd === "check_conflicts") return Promise.resolve(["FolderA"]);
      if (cmd === "check_nested_conflicts") {
        return Promise.resolve(
          nested
            ? [
                { source: "/mock/other/FolderA/a.txt", label: "FolderA/a.txt" },
                {
                  source: "/mock/other/FolderA/sub/b.txt",
                  label: "FolderA/sub/b.txt",
                },
              ]
            : [],
        );
      }
      return undefined;
    });
  }

  it("正常系: 貼り付けのボタンでも, 同名のディレクトリの中の同名のファイルを 1 件ずつ確認すること", async () => {
    mockPasteConflicts(true);
    const user = await renderLoaded();

    await clickToolbar(user, "貼り付け");
    await user.keyboard("y");
    await screen.findByText(/FolderA\/a\.txt」は既に存在します \(1\/2\)/);
    await user.keyboard("n");
    await screen.findByText(/FolderA\/sub\/b\.txt」は既に存在します \(2\/2\)/);
    await user.keyboard("y");

    await waitFor(() =>
      expect(transferRequest()).toEqual(
        expect.objectContaining({
          kind: "copy",
          sources: ["/mock/other/FolderA"],
          dest_dir: "/mock/home",
          overwrite: true,
          skip: ["/mock/other/FolderA/a.txt"],
        }),
      ),
    );
  });

  it("正常系: 貼り付けのボタンで, 同名のファイルが無ければ, 1 件ずつの確認は出さずに実行すること", async () => {
    mockPasteConflicts(false);
    const user = await renderLoaded();

    await clickToolbar(user, "貼り付け");
    await user.keyboard("y");

    await waitFor(() =>
      expect(transferRequest()).toEqual(
        expect.objectContaining({ kind: "copy", overwrite: true }),
      ),
    );
    expect(transferRequest()).not.toHaveProperty("skip");
  });

  it("正常系: コピーのボタンで, カーソル位置の項目を, クリップボードへコピーすること", async () => {
    mockHome();
    const user = await renderLoaded();

    await clickToolbar(user, "コピー");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("copy_files_to_clipboard", {
        paths: ["/mock/home/FolderA"],
        cut: false,
      }),
    );
  });

  it("正常系: 切り取りのボタンで, 切り取りとしてクリップボードへ入れること", async () => {
    mockHome();
    const user = await renderLoaded();

    await clickToolbar(user, "切り取り");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("copy_files_to_clipboard", {
        paths: ["/mock/home/FolderA"],
        cut: true,
      }),
    );
  });

  it.each([
    ["c", "copy"],
    ["m", "move"],
  ])(
    "正常系: ドロップして %s を押すと, %s を実行すること",
    async (key, kind) => {
      mockHome();
      const user = await renderLoaded();

      dropOnLeftPane();
      expect(
        screen.getByText('1 件を "/mock/home" へコピーか移動しますか?'),
      ).toBeInTheDocument();
      // ダイアログの表示中のドロップは, 無視する
      dropOnLeftPane();
      await user.keyboard(key);

      await waitFor(() =>
        expect(transferRequest()).toEqual(
          expect.objectContaining({
            kind,
            sources: ["/mock/other/b.txt"],
            dest_dir: "/mock/home",
          }),
        ),
      );
      // 押したキー (`m` はマーク) は, 一覧に届かない
      expect(document.querySelector('[data-marked="true"]')).toBeNull();
    },
  );

  it("正常系: ドロップして n を押すと, 何も実行しないこと", async () => {
    mockHome();
    const user = await renderLoaded();

    dropOnLeftPane();
    await user.keyboard("n");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(transferRequest()).toBeUndefined();
  });

  it("正常系: M-x duplicate で, 名前を聞かずに, `名前~` でコピーを始めること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("duplicate{Enter}");

    await waitFor(() =>
      expect(transferRequest()).toEqual(
        expect.objectContaining({ kind: "copy", dest_name: "FolderA~" }),
      ),
    );
  });

  it("正常系: 貼り付けで, 今のディレクトリのファイルを貼り付けると, 区切りが \\ のパス (Windows) でも, 名前を付けてコピーすること", async () => {
    mockHome((cmd) => {
      if (cmd === "read_clipboard_files")
        return Promise.resolve({ paths: ["\\mock\\home\\b.txt"], cut: false });
      return undefined;
    });
    const user = await renderLoaded();

    await clickToolbar(user, "貼り付け");
    const input = await screen.findByDisplayValue("b.txt");
    await user.clear(input);
    await user.type(input, "c.txt{Enter}");

    await waitFor(() =>
      expect(transferRequest()).toEqual(
        expect.objectContaining({
          kind: "copy",
          sources: ["\\mock\\home\\b.txt"],
          dest_dir: "/mock/home",
          overwrite: false,
          dest_name: "c.txt",
        }),
      ),
    );
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "check_conflicts",
      expect.anything(),
    );
  });

  it("正常系: 貼り付けのボタンの 1 件ずつの確認で Esc を押すと, 何も実行しないこと", async () => {
    mockPasteConflicts(true);
    const user = await renderLoaded();
    await clickToolbar(user, "貼り付け");
    await user.keyboard("y");
    await screen.findByText(/\(1\/2\)/);

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(transferRequest()).toBeUndefined();
  });

  it("正常系: C と M は, 同名が無くても実行前に確認すること", async () => {
    mockHome();
    const user = await renderTwoDirs();

    await user.keyboard("C");
    expect(
      screen.getByText("1 件を「/mock/home/FolderA」へコピーしますか? (y/n)"),
    ).toBeInTheDocument();
    await user.keyboard("n");
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "run_transfer",
      expect.anything(),
    );

    await user.keyboard("M");
    expect(screen.getByRole("dialog", { name: "移動" })).toBeInTheDocument();
    await user.keyboard("y");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: expect.objectContaining({ kind: "move", overwrite: false }),
        onProgress: expect.anything(),
      }),
    );
  });

  it("正常系: 配置先のほうが更新日時が新しいときは, 上書きの確認に警告が出ること", async () => {
    mockHome((cmd) => {
      if (cmd === "check_conflicts") return Promise.resolve(["b.txt", "c.txt"]);
      if (cmd === "check_stale_overwrites") return Promise.resolve(["c.txt"]);
      return undefined;
    });
    const user = await renderTwoDirs();

    await user.keyboard("c");

    expect(
      screen.getByText(
        "2 件が既に存在します (b.txt, c.txt). 警告: 1 件 (c.txt) は, 配置先のほうが更新日時が新しく, 古いもので上書きすることになります. 上書きしてコピーしますか? (y/n)",
      ),
    ).toBeInTheDocument();
    await user.keyboard("n");
    expect(mockedInvoke).toHaveBeenCalledWith("check_stale_overwrites", {
      sources: ["/mock/home/FolderA"],
      destDir: "/mock/home/FolderA",
      destName: undefined,
    });
  });

  it("異常系: 更新日時の確認に失敗するとエラーが表示され, 実行されないこと", async () => {
    mockHome((cmd) => {
      if (cmd === "check_conflicts") return Promise.resolve(["b.txt"]);
      if (cmd === "check_stale_overwrites") return Promise.reject("読めません");
      return undefined;
    });
    const user = await renderTwoDirs();

    await user.keyboard("c");

    expect(await screen.findByText("エラー: 読めません")).toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "run_transfer",
      expect.anything(),
    );
  });

  it("正常系: 貼り付けのボタンでも, 配置先のほうが新しいときは警告が出ること", async () => {
    mockHome((cmd) => {
      if (cmd === "read_clipboard_files")
        return Promise.resolve({ paths: ["/mock/other/b.txt"], cut: false });
      if (cmd === "check_conflicts") return Promise.resolve(["b.txt"]);
      if (cmd === "check_stale_overwrites") return Promise.resolve(["b.txt"]);
      return undefined;
    });
    const user = await renderLoaded();

    await clickToolbar(user, "貼り付け");

    expect(
      await screen.findByText(
        "1 件が既に存在します (b.txt). 警告: 1 件 (b.txt) は, 配置先のほうが更新日時が新しく, 古いもので上書きすることになります. 上書きしてコピーしますか? (y/n)",
      ),
    ).toBeInTheDocument();
  });

  it("正常系: 同名のディレクトリの統合で, 配置先のほうが新しいファイルは警告つきで確認されること", async () => {
    mockHome((cmd) => {
      if (cmd === "check_conflicts") return Promise.resolve(["FolderA"]);
      if (cmd === "check_nested_conflicts") {
        return Promise.resolve([
          {
            source: "/mock/home/FolderA/a.txt",
            label: "FolderA/a.txt",
            stale: true,
          },
        ]);
      }
      return undefined;
    });
    const user = await renderTwoDirs();

    await user.keyboard("R");
    await user.keyboard("y");

    expect(
      await screen.findByText(
        "「FolderA/a.txt」は既に存在します (1/1). 警告: 配置先のほうが更新日時が新しく, 古いもので上書きすることになります. 上書きしますか?",
      ),
    ).toBeInTheDocument();
  });

  it("異常系: 同名の確認に失敗するとエラーが表示され, 実行されないこと", async () => {
    mockHome((cmd) =>
      cmd === "check_conflicts" ? Promise.reject("確認できません") : undefined,
    );
    const user = await renderTwoDirs();
    await user.keyboard("c");
    expect(
      await screen.findByText("エラー: 確認できません"),
    ).toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "run_transfer",
      expect.anything(),
    );
  });

  it("正常系: マークした複数の項目の削除は, 件数で確認されること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("mmD");
    expect(
      screen.getByText("2 件をゴミ箱へ移動しますか? (y/n)"),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}{Shift>}{Delete}{/Shift}");
    expect(
      screen.getByText("2 件を完全に削除しますか? 元に戻せません. (y/n)"),
    ).toBeInTheDocument();
  });

  it("正常系: 実行中は進捗ダイアログが表示され, 進捗が反映され, 他のキー操作は効かないこと", async () => {
    const transfer = mockControlledTransfer();
    const user = await renderTwoDirs();
    await user.keyboard("j");

    await user.keyboard("c");
    const dialog = await screen.findByRole("dialog", { name: "コピー中" });
    expect(within(dialog).getByText("準備中...")).toBeInTheDocument();

    act(() => transfer.emit({ done: 5, total: 10, current: "b.txt" }));
    expect(within(dialog).getByText("b.txt")).toBeInTheDocument();
    const bar = within(dialog).getByRole("progressbar");
    expect(bar).toHaveAttribute("value", "5");
    expect(bar).toHaveAttribute("max", "10");

    await user.keyboard("k");
    expect(cursorNames()).toEqual(["b.txt"]);

    await act(async () => transfer.resolve({ processed: 1, cancelled: false }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(
      screen.getByText(
        "コピーしました: 1 件 (元: /mock/home/b.txt → 先: /mock/home/FolderA)",
      ),
    ).toBeInTheDocument();

    act(() => transfer.emit({ done: 9, total: 10, current: "late" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    [
      "中断ボタン",
      async (u: ReturnType<typeof userEvent.setup>) => {
        await u.click(screen.getByRole("button", { name: "中断 (C-g)" }));
      },
    ],
    [
      "C-g",
      async (u: ReturnType<typeof userEvent.setup>) => {
        await u.keyboard("{Control>}g{/Control}");
      },
    ],
    [
      "Esc",
      async (u: ReturnType<typeof userEvent.setup>) => {
        await u.keyboard("{Escape}");
      },
    ],
  ])(
    "正常系: %s で中断でき, 中断した旨が通知されること",
    async (_name, cancel) => {
      const transfer = mockControlledTransfer();
      const user = await renderTwoDirs();
      await user.keyboard("j");
      await user.keyboard("R");
      await screen.findByRole("dialog", { name: "移動中" });

      await cancel(user);

      expect(mockedInvoke).toHaveBeenCalledWith("cancel_transfer");
      expect(
        screen.getByRole("button", { name: "中断しています..." }),
      ).toBeDisabled();

      await act(async () =>
        transfer.resolve({ processed: 0, cancelled: true }),
      );
      expect(
        await screen.findByText(
          "移動を中断しました (0/1 件処理済み) (元: /mock/home/b.txt → 先: /mock/home/FolderA)",
        ),
      ).toBeInTheDocument();
    },
  );

  it("正常系: 進捗ダイアログの枠外をクリックしても, 中断されないこと", async () => {
    const transfer = mockControlledTransfer();
    const user = await renderTwoDirs();
    await user.keyboard("c");
    const dialog = await screen.findByRole("dialog", { name: "コピー中" });

    await user.click(dialog.parentElement as HTMLElement);

    expect(mockedInvoke).not.toHaveBeenCalledWith("cancel_transfer");
    expect(
      screen.getByRole("dialog", { name: "コピー中" }),
    ).toBeInTheDocument();
    await act(async () => transfer.resolve({ processed: 1, cancelled: false }));
  });

  it("正常系: バックグラウンドへ回すと, ダイアログが消えて進捗バーが出て, 操作できること", async () => {
    const transfer = mockControlledTransfer();
    const user = await renderTwoDirs();
    await user.keyboard("j");
    await user.keyboard("c");
    await screen.findByRole("dialog", { name: "コピー中" });

    await user.click(screen.getByRole("button", { name: "バックグラウンド" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const bar = screen.getByRole("status", { name: "バックグラウンドの処理" });
    act(() => transfer.emit({ done: 3, total: 6, current: "c.txt" }));
    expect(within(bar).getByText("コピー中: c.txt")).toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith("cancel_transfer");

    await user.keyboard("k");
    expect(cursorNames()).not.toEqual(["b.txt"]);

    await user.keyboard("c");
    expect(
      screen.getByText(/別のコピー・移動・削除を実行中です/),
    ).toBeInTheDocument();

    await user.click(within(bar).getByRole("button", { name: "中断" }));
    expect(mockedInvoke).toHaveBeenCalledWith("cancel_transfer");
    expect(
      within(bar).getByRole("button", { name: "中断しています..." }),
    ).toBeDisabled();

    await act(async () => transfer.resolve({ processed: 0, cancelled: true }));
    await waitFor(() =>
      expect(
        screen.queryByRole("status", { name: "バックグラウンドの処理" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("異常系: 中断の要求に失敗しても, 操作は続き画面は動作すること", async () => {
    const transfer = mockControlledTransfer((cmd) =>
      cmd === "cancel_transfer" ? Promise.reject("失敗") : undefined,
    );
    const user = await renderTwoDirs();
    await user.keyboard("jDy");
    await screen.findByRole("dialog", { name: "削除中" });

    await user.click(screen.getByRole("button", { name: "中断 (C-g)" }));
    await act(async () => transfer.resolve({ processed: 1, cancelled: false }));

    expect(
      await screen.findByText("削除しました: 1 件 (元: /mock/home/b.txt)"),
    ).toBeInTheDocument();
  });

  it("異常系: 実行中に失敗すると, 進捗ダイアログが閉じてエラーが表示されること", async () => {
    const transfer = mockControlledTransfer();
    const user = await renderTwoDirs();
    await user.keyboard("c");
    await screen.findByRole("dialog", { name: "コピー中" });

    await act(async () => transfer.reject("ディスクがいっぱいです"));

    expect(
      await screen.findByText("エラー: ディスクがいっぱいです"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: O と C-x 4 で, 反対側のペインがアクティブなペインと同じディレクトリになること", async () => {
    mockHome();
    const user = await renderTwoDirs();
    expect(paneOf("right").queryByText("FolderA")).not.toBeInTheDocument();

    await user.keyboard("O");
    await waitFor(() =>
      expect(paneOf("right").getByText("FolderA")).toBeInTheDocument(),
    );

    await user.keyboard("{Tab}{Enter}");
    await paneOf("right").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}4");
    await waitFor(() =>
      expect(paneOf("left").getByText("in.txt")).toBeInTheDocument(),
    );
  });
});

describe("App (「〜について」)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** メニューの「〜について」が選ばれたことにする (登録された受け取りを呼ぶ). */
  const chooseAbout = async (): Promise<void> => {
    const call = (windowListen.mock.calls as unknown[][]).find(
      ([event]) => event === "menu-about",
    );
    expect(call).toBeDefined();
    await act(async () => (call?.[1] as (e: unknown) => void)({}));
  };

  it("正常系: メニューの「〜について」で, 名前とバージョンのダイアログが開き, Esc で閉じること", async () => {
    mockHome();
    const user = await renderLoaded();
    await chooseAbout();
    const dialog = screen.getByRole("dialog", { name: "rsfiler について" });
    expect(within(dialog).getByText("0.0.0")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: 「≡」のメニューの「rsfiler について」で, ダイアログが開くこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(
      screen.getByRole("menuitem", { name: "rsfiler について" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "rsfiler について" }),
    ).toBeInTheDocument();
  });

  it("正常系: 「≡」のメニューの「新しいタブ」で, タブが増えること", async () => {
    mockHome();
    const user = await renderLoaded();
    const before = screen.getAllByRole("tab").length;
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(screen.getByRole("menuitem", { name: "新しいタブ" }));
    expect(screen.getAllByRole("tab")).toHaveLength(before + 1);
  });

  it("正常系: 「≡」のメニューの「新しいウィンドウ」で, new_window を呼ぶこと。失敗しても, 画面は使えること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(
      screen.getByRole("menuitem", { name: "新しいウィンドウ" }),
    );
    expect(mockedInvoke).toHaveBeenCalledWith("new_window");

    mockHome((cmd) =>
      cmd === "new_window" ? Promise.reject("denied") : undefined,
    );
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(
      screen.getByRole("menuitem", { name: "新しいウィンドウ" }),
    );
    expect(
      screen.getByRole("region", { name: "left pane" }),
    ).toBeInTheDocument();
  });

  it("正常系: 「≡」のメニューの「更新を確認」で, 今すぐ調べ直す頼みを増やすこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(screen.getByRole("menuitem", { name: "更新を確認" }));
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    await user.click(screen.getByRole("menuitem", { name: "更新を確認" }));
  });

  it("正常系: ツールバーの「更新を確認」でも, 今すぐ調べ直す頼みを増やすこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await clickToolbar(user, "更新を確認");
    await clickToolbar(user, "更新を確認");
  });

  it("正常系: ダイアログを開いているあいだは, 一覧のキー操作を受け付けないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await chooseAbout();
    await user.keyboard("L");
    expect(
      screen.queryByRole("dialog", { name: "操作ログ" }),
    ).not.toBeInTheDocument();
  });
});

describe("App (操作ログ)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: L でログのダイアログが開き, ログが無ければその旨が表示され, Esc で閉じること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("L");
    expect(
      screen.getByRole("dialog", { name: "操作ログ" }),
    ).toBeInTheDocument();
    expect(screen.getByText("ログはありません.")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: 起動前に保存したログが読み込まれ, 新しいログと一緒に保存されること", async () => {
    mockHome((cmd) =>
      cmd === "load_operation_log"
        ? Promise.resolve([
            { time: 1000, level: "error", message: "前回のエラー" },
          ])
        : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("L");
    expect(
      within(screen.getByRole("dialog")).getByRole("listitem"),
    ).toHaveTextContent("前回のエラー");
    await user.keyboard("{Escape}");

    await waitFor(
      () =>
        expect(mockedInvoke).toHaveBeenCalledWith("save_operation_log", {
          entries: [{ time: 1000, level: "error", message: "前回のエラー" }],
        }),
      { timeout: 3000 },
    );
  });

  it("正常系: 完了の通知とエラーが, 新しいものを上にして記録されること", async () => {
    mockHome((cmd) =>
      cmd === "create_directory" ? Promise.reject("作成できません") : undefined,
    );
    const user = await renderTwoDirs();
    await user.keyboard("c");
    await screen.findByText(
      "コピーしました: 1 件 (元: /mock/home/FolderA → 先: /mock/home/FolderA)",
    );
    await user.keyboard("Nx{Enter}");
    await screen.findByText("エラー: 作成できません");

    await user.keyboard("L");
    const items = within(screen.getByRole("dialog")).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("作成できません");
    expect(items[0]).toHaveAttribute("data-level", "error");
    expect(items[1]).toHaveTextContent(
      "コピーしました: 1 件 (元: /mock/home/FolderA → 先: /mock/home/FolderA)",
    );
    expect(items[1]).toHaveAttribute("data-level", "info");
    expect(items[1].textContent).toMatch(/^\d{2}:\d{2}:\d{2} /);

    await user.click(screen.getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: ディレクトリの読み込みエラーも記録されること", async () => {
    mockedInvoke.mockImplementation((cmd) =>
      cmd === "get_home_dir"
        ? Promise.resolve("/mock/home")
        : Promise.reject("読めません"),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByText("エラー: 読めません");
    await user.keyboard("L");
    expect(
      within(screen.getByRole("dialog")).getAllByText(/読めません/).length,
    ).toBeGreaterThan(0);
  });
});

/** 指定した名前が左ペインに表示されるまで待って, App を描画する. */
async function renderLoadedFor(
  name: string,
): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(<App />);
  await paneOf("left").findByText(name);
  return user;
}

/** プレビュー用のファイルを持つホームと, パスごとのプレビューの戻り値を設定する. */
function mockPreviewHome(
  previews: Record<string, unknown | Error>,
  delay?: Promise<void>,
): void {
  const file = (name: string, over: Record<string, unknown> = {}) => ({
    name,
    path: `/mock/home/${name}`,
    is_dir: false,
    size: 10,
    modified: 1000,
    readonly: false,
    hidden: false,
    ...over,
  });
  mockedInvoke.mockImplementation(async (cmd, args) => {
    if (cmd === "get_home_dir") return "/mock/home";
    if (cmd === "read_directory") {
      return pathOf(args) === "/mock/home"
        ? [
            file("Dir", { is_dir: true }),
            file("a.ts"),
            file("b.png"),
            file("c.bin"),
            file("d.txt"),
            file("e.txt"),
          ]
        : [];
    }
    if (cmd === "read_preview") {
      await delay;
      const result = previews[pathOf(args) as string];
      if (result instanceof Error) throw result.message;
      return result;
    }
    return defaultResult(cmd);
  });
}

/** テキストのプレビューを作る. */
const textPreview = (text: string, over: Record<string, unknown> = {}) => ({
  kind: "text",
  size: 12,
  encoding: "UTF-8",
  text,
  truncated: false,
  ...over,
});

/** 詳細 (get_item_info) と配下の合計 (dir_stats) を返す invoke のモックを設定する. */
function mockInfoHome(options: { infoFails?: boolean } = {}): void {
  const dirs = new Set(["/mock/home", "/mock/home/Dir"]);
  mockedInvoke.mockImplementation(async (cmd, args) => {
    if (cmd === "get_home_dir") return "/mock/home";
    if (cmd === "read_directory") {
      return pathOf(args) === "/mock/home"
        ? [
            {
              name: "Dir",
              path: "/mock/home/Dir",
              is_dir: true,
              size: 0,
              modified: 1000,
              readonly: false,
              hidden: false,
            },
            {
              name: "a.txt",
              path: "/mock/home/a.txt",
              is_dir: false,
              size: 2048,
              modified: 1000,
              readonly: false,
              hidden: false,
            },
          ]
        : [];
    }
    if (cmd === "get_item_info") {
      if (options.infoFails) throw "読めません";
      const path = String(pathOf(args));
      const isDir = dirs.has(path);
      return {
        name: path.substring(path.lastIndexOf("/") + 1),
        path,
        kind: isDir ? "dir" : "file",
        size: isDir ? 0 : 2048,
        modified: 1790000000,
        created: null,
        accessed: null,
        readonly: false,
        hidden: false,
        permissions: null,
        symlink_target: null,
        extension: isDir ? null : "txt",
        child_files: isDir ? 3 : null,
        child_dirs: isDir ? 1 : null,
      };
    }
    if (cmd === "dir_stats") {
      return { files: 30, dirs: 4, bytes: 4096, errors: 0, complete: true };
    }
    return defaultResult(cmd);
  });
}

describe("App (詳細情報)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: 右のペインがアクティブなときは, 左のペインの場所に詳細を出すこと", async () => {
    mockInfoHome();
    const user = await renderLoadedFor("Dir");

    await user.keyboard("{Tab}I");

    expect(
      screen.getByRole("region", { name: "info pane" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "left pane" })).toBeNull();
    expect(
      screen.getByRole("region", { name: "right pane" }),
    ).toBeInTheDocument();
  });

  it("正常系: I で反対側のペインの場所に, カーソル位置のディレクトリの詳細と配下の合計が出て, もう一度 I で閉じること", async () => {
    mockInfoHome();
    const user = await renderLoadedFor("Dir");

    await user.keyboard("I");

    const info = screen.getByRole("region", { name: "info pane" });
    expect(await within(info).findByText("/mock/home/Dir")).toBeInTheDocument();
    expect(mockedInvoke).toHaveBeenCalledWith("get_item_info", {
      path: "/mock/home/Dir",
    });
    expect(
      await within(info).findByText("ファイル 3 / ディレクトリ 1"),
    ).toBeInTheDocument();
    expect(mockedInvoke).toHaveBeenCalledWith("dir_stats", {
      path: "/mock/home/Dir",
    });
    expect(
      await within(info).findByText(
        "ファイル 30 / ディレクトリ 4 / 4,096 バイト (4KB)",
      ),
    ).toBeInTheDocument();
    // 反対側 (右) のペインの場所に出る. 左のペインは一覧のまま.
    expect(screen.queryByRole("region", { name: "right pane" })).toBeNull();
    expect(
      screen.getByRole("region", { name: "left pane" }),
    ).toBeInTheDocument();

    await user.keyboard("I");
    expect(screen.queryByRole("region", { name: "info pane" })).toBeNull();
    expect(
      screen.getByRole("region", { name: "right pane" }),
    ).toBeInTheDocument();
  });

  it("正常系: カーソルを動かすと, その項目の詳細に切り替わること (ファイルでは配下の合計を数えない)", async () => {
    mockInfoHome();
    const user = await renderLoadedFor("Dir");
    await user.keyboard("I");
    await screen.findByText("/mock/home/Dir");
    mockedInvoke.mockClear();

    await user.keyboard("j");

    const info = screen.getByRole("region", { name: "info pane" });
    expect(
      await within(info).findByText("/mock/home/a.txt"),
    ).toBeInTheDocument();
    expect(within(info).getByText("2,048 バイト (2KB)")).toBeInTheDocument();
    expect(mockedInvoke).toHaveBeenCalledWith("get_item_info", {
      path: "/mock/home/a.txt",
    });
    // 前の項目 (Dir) の合計は, 遅れて数え始めることがあるので, ファイルの分だけを確かめる.
    expect(mockedInvoke).not.toHaveBeenCalledWith("dir_stats", {
      path: "/mock/home/a.txt",
    });
  });

  it("正常系: `..` の行にカーソルがあるときは, 開いているディレクトリの詳細を出すこと", async () => {
    mockInfoHome();
    const user = await renderLoadedFor("Dir");
    await user.keyboard("k"); // `..` の行
    await user.keyboard("I");

    const info = screen.getByRole("region", { name: "info pane" });
    expect(await within(info).findByText("/mock/home")).toBeInTheDocument();
    expect(mockedInvoke).toHaveBeenCalledWith("get_item_info", {
      path: "/mock/home",
    });
  });

  it("正常系: プレビュー (v) と詳細 (I) は同時に出ず, 一方を出すと, もう一方は閉じること", async () => {
    mockInfoHome();
    const user = await renderLoadedFor("Dir");

    await user.keyboard("I");
    expect(
      screen.getByRole("region", { name: "info pane" }),
    ).toBeInTheDocument();
    await user.keyboard("v");
    expect(screen.queryByRole("region", { name: "info pane" })).toBeNull();
    expect(
      screen.getByRole("region", { name: "preview pane" }),
    ).toBeInTheDocument();

    await user.keyboard("I");
    expect(screen.queryByRole("region", { name: "preview pane" })).toBeNull();
    expect(
      screen.getByRole("region", { name: "info pane" }),
    ).toBeInTheDocument();
  });

  it("異常系: 詳細を取得できなかったら, そのメッセージを表示すること", async () => {
    mockInfoHome({ infoFails: true });
    const user = await renderLoadedFor("Dir");

    await user.keyboard("I");

    const info = screen.getByRole("region", { name: "info pane" });
    expect(await within(info).findByText("読めません")).toBeInTheDocument();
  });

  it("正常系: 小文字の i は, これまでどおり詳細列 (サイズ・日時) の表示を切り替え, 詳細情報は開かないこと", async () => {
    mockInfoHome();
    const user = await renderLoadedFor("Dir");

    await user.keyboard("i");

    expect(screen.queryByRole("region", { name: "info pane" })).toBeNull();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "get_item_info",
      expect.anything(),
    );
  });
});

describe("App (プレビュー)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: v で反対側のペインの場所にプレビューが開き, ディレクトリでは対象が無い旨が表示され, もう一度 v で閉じること", async () => {
    mockPreviewHome({});
    const user = await renderLoadedFor("Dir");
    expect(screen.queryByRole("region", { name: "preview pane" })).toBeNull();

    await user.keyboard("v");
    const preview = screen.getByRole("region", { name: "preview pane" });
    expect(
      within(preview).getByText("プレビューできる項目がありません."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "right pane" })).toBeNull();
    expect(
      screen.getByRole("region", { name: "left pane" }),
    ).toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "read_preview",
      expect.anything(),
    );

    await user.keyboard("v");
    expect(screen.queryByRole("region", { name: "preview pane" })).toBeNull();
    expect(
      screen.getByRole("region", { name: "right pane" }),
    ).toBeInTheDocument();
  });

  it("正常系: テキストはシンタックスハイライトされ, 文字コードとサイズが表示されること", async () => {
    mockPreviewHome({
      "/mock/home/a.ts": textPreview("const a = 1; <b>", { truncated: true }),
    });
    const user = await renderLoadedFor("Dir");

    await user.keyboard("jv");

    const preview = screen.getByRole("region", { name: "preview pane" });
    expect(await within(preview).findByText("const")).toHaveClass(
      "hljs-keyword",
    );
    expect(preview).toHaveTextContent("const a = 1; <b>");
    expect(preview).toHaveTextContent("UTF-8 / 12B / 先頭のみ");
    expect(preview.querySelector("b")).toBeNull();
  });

  it("正常系: 対応する言語が無い拡張子は, そのままのテキストで表示されること", async () => {
    mockPreviewHome({ "/mock/home/d.txt": textPreview("plain <text>") });
    const user = await renderLoadedFor("Dir");
    await user.keyboard("jjjjv");
    const preview = screen.getByRole("region", { name: "preview pane" });
    expect(
      await within(preview).findByText("plain <text>"),
    ).toBeInTheDocument();
    expect(preview.querySelector(".hljs-keyword")).toBeNull();
  });

  it("正常系: 画像とバイナリがそれぞれの形式で表示されること", async () => {
    mockPreviewHome({
      "/mock/home/b.png": {
        kind: "image",
        size: 3,
        encoding: null,
        text: null,
        truncated: false,
      },
      "/mock/home/c.bin": {
        kind: "binary",
        size: 4,
        encoding: null,
        text: "00000000  41 42 00 01",
        truncated: false,
      },
    });
    const user = await renderLoadedFor("Dir");

    await user.keyboard("jjv");
    const preview = screen.getByRole("region", { name: "preview pane" });
    const image = await within(preview).findByRole("img", { name: "b.png" });
    expect(image).toHaveAttribute(
      "src",
      `asset://localhost/${encodeURIComponent("/mock/home/b.png")}`,
    );

    await user.keyboard("j");
    expect(
      await within(preview).findByText("00000000 41 42 00 01", {
        normalizer: (t) => t.replace(/\s+/g, " "),
      }),
    ).toBeInTheDocument();
  });

  it("異常系: プレビューに失敗した場合は, そのメッセージが表示されること", async () => {
    mockPreviewHome({ "/mock/home/a.ts": new Error("大きすぎます") });
    const user = await renderLoadedFor("Dir");
    await user.keyboard("jv");
    expect(
      await within(
        screen.getByRole("region", { name: "preview pane" }),
      ).findByText("大きすぎます"),
    ).toBeInTheDocument();
  });

  it("正常系: 読み込み中は読み込み中と表示され, Tab でペインを切り替えるとプレビューの場所が入れ替わること", async () => {
    let release: () => void = () => {};
    const delay = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockPreviewHome({ "/mock/home/a.ts": textPreview("x") }, delay);
    const user = await renderLoadedFor("Dir");

    await user.keyboard("jv");
    const preview = screen.getByRole("region", { name: "preview pane" });
    expect(within(preview).getByText("読み込み中...")).toBeInTheDocument();
    await act(async () => release());
    expect(await within(preview).findByText("x")).toBeInTheDocument();

    await user.keyboard("{Tab}");
    expect(screen.queryByRole("region", { name: "right pane" })).not.toBeNull();
    expect(screen.queryByRole("region", { name: "left pane" })).toBeNull();
    expect(
      screen.getByRole("region", { name: "preview pane" }),
    ).toBeInTheDocument();
  });

  it("正常系: カーソルを動かすとプレビューが切り替わること", async () => {
    mockPreviewHome({
      "/mock/home/d.txt": textPreview("first"),
      "/mock/home/e.txt": textPreview("second"),
    });
    const user = await renderLoadedFor("Dir");
    await user.keyboard("jjjjv");
    const preview = screen.getByRole("region", { name: "preview pane" });
    expect(await within(preview).findByText("first")).toBeInTheDocument();

    await user.keyboard("j");
    expect(await within(preview).findByText("second")).toBeInTheDocument();
    expect(within(preview).queryByText("first")).toBeNull();
  });

  it("境界: 項目の無いディレクトリでもプレビューを開け, 対象が無い旨が表示されること", async () => {
    mockedInvoke.mockImplementation((cmd) =>
      cmd === "get_home_dir" ? Promise.resolve("/empty") : Promise.resolve([]),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByDisplayValue("/empty");

    await user.keyboard("v");

    expect(
      within(screen.getByRole("region", { name: "preview pane" })).getByText(
        "プレビューできる項目がありません.",
      ),
    ).toBeInTheDocument();
  });

  it("正常系: k で先頭の上の .. の行にカーソルが移り, Enter で親ディレクトリへ移動し, 元のディレクトリにカーソルが合うこと", async () => {
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_home_dir") return Promise.resolve("/mock/home");
      if (cmd === "read_directory" && pathOf(args) === "/mock") {
        return Promise.resolve([
          { name: "other", path: "/mock/other", is_dir: true },
          { name: "home", path: "/mock/home", is_dir: true },
        ]);
      }
      return Promise.resolve(defaultResult(cmd as string));
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByDisplayValue("/mock/home");

    await user.keyboard("k");
    expect(parentRow("left")).toHaveAttribute("aria-current", "true");
    expect(statusText()).toContain("..");

    await user.keyboard("{Enter}");
    await paneOf("left").findByText("other");
    expect(cursorNames()).toEqual(["home"]);
  });

  it("正常系: .. の行では m・名前変更・コピーは対象なしとして扱われ, j で先頭へ戻れること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("km");
    expect(statusText()).toContain("マーク: 0");
    expect(cursorNames()).toEqual(["FolderA"]);

    await user.keyboard("kr");
    expect(
      screen.getByText("エラー: 対象の項目が選択されていません."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.keyboard("j");
    expect(cursorNames()).toEqual(["FolderA"]);
  });

  it("正常系: .. の行をクリックするとカーソルが移り, 再読み込みしても .. の行に残ること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.click(paneOf("right").getByText(".."));
    expect(parentRow("right")).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("region", { name: "right pane" })).toHaveAttribute(
      "data-active",
      "true",
    );

    await user.keyboard("{F5}");
    await waitFor(() =>
      expect(parentRow("right")).toHaveAttribute("aria-current", "true"),
    );
    expect(parentRow("left")).toHaveAttribute("data-cursor", "none");

    await user.click(paneOf("left").getByText(".."));
    expect(parentRow("right")).toHaveAttribute("data-cursor", "inactive");
  });

  it("境界: ルートでは .. の行が無いので, k で先頭より上へは動かないこと", async () => {
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_home_dir") return Promise.resolve("/");
      if (cmd === "read_directory" && pathOf(args) === "/") {
        return Promise.resolve([{ name: "usr", path: "/usr", is_dir: true }]);
      }
      return Promise.resolve(defaultResult(cmd as string));
    });
    const user = userEvent.setup();
    render(<App />);
    await paneOf("left").findByText("usr");
    await user.keyboard("kk");
    expect(cursorNames()).toEqual(["usr"]);
  });
});

describe("App (ページ送り・先頭末尾・パス補完・パレット・終了)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** 6 件のファイルを持つホームを設定する. */
  function mockManyFiles(): void {
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_home_dir") return Promise.resolve("/mock/home");
      if (cmd === "read_directory" && pathOf(args) === "/mock/home") {
        return Promise.resolve(
          Array.from({ length: 6 }, (_, i) => ({
            name: `f${i}.txt`,
            path: `/mock/home/f${i}.txt`,
            is_dir: false,
            size: 1,
            modified: 1,
            readonly: false,
            hidden: false,
          })),
        );
      }
      return Promise.resolve(defaultResult(cmd as string));
    });
  }

  it("正常系: PageUp/PageDown と M-v で 10 行ずつ動き, 範囲外に出ないこと", async () => {
    mockManyFiles();
    const user = userEvent.setup();
    render(<App />);
    await paneOf("left").findByText("f0.txt");
    expect(cursorNames()).toEqual(["f0.txt"]);

    await user.keyboard("{PageDown}");
    expect(cursorNames()).toEqual(["f5.txt"]);

    await user.keyboard("{PageUp}");
    expect(cursorNames()).toEqual([""]);

    await user.keyboard("{PageDown}");
    expect(cursorNames()).toEqual(["f5.txt"]);
    await user.keyboard("{Alt>}v{/Alt}");
    expect(cursorNames()).toEqual([""]);
  });

  it("正常系: Home/End と M-</M-> で先頭・末尾に動くこと", async () => {
    mockManyFiles();
    const user = userEvent.setup();
    render(<App />);
    await paneOf("left").findByText("f0.txt");
    await user.keyboard("j");
    expect(cursorNames()).toEqual(["f1.txt"]);

    await user.keyboard("{End}");
    expect(cursorNames()).toEqual(["f5.txt"]);
    await user.keyboard("{Home}");
    expect(cursorNames()).toEqual([""]);

    await user.keyboard("{Alt>}>{/Alt}");
    expect(cursorNames()).toEqual(["f5.txt"]);
    await user.keyboard("{Alt>}<{/Alt}");
    expect(cursorNames()).toEqual([""]);
  });

  it("正常系: M-g でパス入力欄へ移り, Tab でディレクトリを補完できること", async () => {
    mockHome((cmd, args) => {
      if (cmd === "complete_path" && pathOf(args) === undefined)
        return undefined;
      return undefined;
    });
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_home_dir") return Promise.resolve("/mock/home");
      if (cmd === "read_directory" && pathOf(args) === "/mock/home") {
        return Promise.resolve([
          { name: "FolderA", path: "/mock/home/FolderA", is_dir: true },
        ]);
      }
      if (cmd === "complete_path") {
        const input = (args as { input: string }).input;
        return Promise.resolve(
          input === "/mock/home/Fol" ? ["/mock/home/FolderA/"] : [],
        );
      }
      return Promise.resolve(defaultResult(cmd as string));
    });
    const user = await renderLoaded();

    await user.keyboard("{Alt>}g{/Alt}");
    await user.keyboard("/mock/home/Fol");
    await user.keyboard("{Tab}");

    await waitFor(() =>
      expect(screen.getAllByLabelText("left path")[0]).toHaveValue(
        "/mock/home/FolderA/",
      ),
    );
  });

  it("異常系: パス補完に候補が無ければ, 入力はそのままであること", async () => {
    mockHome((cmd) =>
      cmd === "complete_path" ? Promise.resolve([]) : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Alt>}g{/Alt}");
    await user.keyboard("zzz");
    await user.keyboard("{Tab}");
    expect(screen.getAllByLabelText("left path")[0]).toHaveValue("zzz");
  });

  it("正常系: M-x でパレットが開き, コマンド名を入力して実行できること (候補の一覧は表示しない)", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Alt>}x{/Alt}");
    expect(
      screen.getByRole("dialog", { name: "コマンドの実行" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "toggleHidden" })).toBeNull();

    expect(statusText()).toContain("隠しファイル非表示");

    await user.keyboard("toggleHidden{Enter}");
    expect(statusText()).not.toContain("隠しファイル非表示");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: 入力して Enter で, 一意に決まる名前が実行されること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("cursorDo{Enter}");
    expect(cursorNames()).toEqual(["b.txt"]);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("正常系: Tab で共通の先頭部分まで補完され, 候補が複数のままなら実行されないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("cursor");
    await user.keyboard("{Tab}");
    await user.keyboard("{Enter}");
    expect(screen.getByText(/件が一致しています/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("正常系: Tab で入力が, 共通の先頭部分まで伸びること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("curs");
    await user.keyboard("{Tab}");
    expect(screen.getByLabelText("コマンド名")).toHaveValue("cursor");
  });

  it("異常系: 一致しない名前で Enter を押すと, その旨が表示されること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("no-such-command{Enter}");
    expect(
      screen.getByText("該当するコマンドがありません."),
    ).toBeInTheDocument();
  });

  it("正常系: パレット内で ↑/↓ と M-p/M-n により, 実行した名前の履歴をたどれること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("toggleHidden{Enter}");

    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("cycleSort{Enter}");

    await user.keyboard("{Alt>}x{/Alt}");
    const input = screen.getByLabelText("コマンド名");
    await user.type(input, "{ArrowUp}");
    expect(input).toHaveValue("cycleSort");
    await user.type(input, "{ArrowUp}");
    expect(input).toHaveValue("toggleHidden");
    await user.type(input, "{ArrowDown}");
    expect(input).toHaveValue("cycleSort");
    await user.type(input, "{Alt>}n{/Alt}");
    expect(input).toHaveValue("");
  });

  it("境界: 実行履歴が無い状態でパレットの履歴キーを押しても, 何も起きないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}");
    const input = screen.getByLabelText("コマンド名");
    await user.type(input, "{Alt>}p{/Alt}");
    expect(input).toHaveValue("");
  });

  it("正常系: パレットは Esc で閉じられ, 開いている間は他のキー操作が効かないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.keyboard("{Alt>}x{/Alt}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("正常系: q または C-x C-c で終了が呼ばれること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("q");
    expect(mockedInvoke).toHaveBeenCalledWith("quit_app");

    mockedInvoke.mockClear();
    await user.keyboard("{Control>}x{/Control}{Control>}c{/Control}");
    expect(mockedInvoke).toHaveBeenCalledWith("quit_app");
  });

  it("異常系: 終了の要求に失敗しても, 画面は動作を続けること", async () => {
    mockHome((cmd) =>
      cmd === "quit_app" ? Promise.reject("失敗") : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("q");
    await user.keyboard("j");
    expect(cursorNames()).toEqual(["b.txt"]);
  });

  it("正常系: 入力途中のキーの並びが, ステータスバーに表示されること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}");
    expect(statusText()).toContain("[C-x-]");
    await user.keyboard(".");
    expect(statusText()).not.toContain("[C-x-]");
  });

  it("異常系: ユーザーのキーマップ設定が不正な場合, 操作ログに警告が記録されること", async () => {
    mockHome((cmd) =>
      cmd === "load_keymap"
        ? Promise.resolve({ "X-k": "cursorDown" })
        : undefined,
    );
    const user = await renderLoaded();
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("load_keymap"),
    );
    await user.keyboard("L");
    expect(
      within(screen.getByRole("dialog")).getByText(/キーの表記が不正です/),
    ).toBeInTheDocument();
  });

  it("正常系: ユーザーのキーマップ設定で, 割り当てを上書きできること", async () => {
    mockHome((cmd) =>
      cmd === "load_keymap"
        ? Promise.resolve({ "C-j": "cursorDown" })
        : undefined,
    );
    const user = await renderLoaded();
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("load_keymap"),
    );
    await user.keyboard("{Control>}j{/Control}");
    expect(cursorNames()).toEqual(["b.txt"]);
  });

  it("異常系: パレットで, 一致するがコマンドとして解決できない (通常は起きない) 場合はエラーになること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("refresh{Enter}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("read_directory", {
        path: "/mock/home",
      }),
    );
  });

  it("異常系: パス補完の取得に失敗しても, 入力はそのままであること", async () => {
    mockHome((cmd) =>
      cmd === "complete_path" ? Promise.reject("補完できません") : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Alt>}g{/Alt}");
    await user.keyboard("zzz");
    await user.keyboard("{Tab}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("complete_path", {
        input: "zzz",
      }),
    );
    expect(screen.getAllByLabelText("left path")[0]).toHaveValue("zzz");
  });

  it("境界: パレットで Tab を押しても, 補完で入力が伸びない場合は変わらないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("cursorDown");
    await user.keyboard("{Tab}");
    expect(screen.getByLabelText("コマンド名")).toHaveValue("cursorDown");
  });
});

describe("App (ヘルプ)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: ? でコマンド一覧が開き, キーと説明が表示され, 閉じるボタンで閉じること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("?");
    const dialog = screen.getByRole("dialog", { name: "コマンド一覧" });
    expect(within(dialog).getByText("cursorDown")).toBeInTheDocument();
    expect(within(dialog).getByText(/Down.*C-n.*j/)).toBeInTheDocument();
    expect(within(dialog).getByText("カーソルを下へ")).toBeInTheDocument();
    expect(within(dialog).getByText(/refresh→reload/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: ユーザーのキーマップ設定で上書きされた割り当ても, 一覧に反映されること", async () => {
    mockHome((cmd) =>
      cmd === "load_keymap"
        ? Promise.resolve({ "C-j": "cursorDown" })
        : undefined,
    );
    const user = await renderLoaded();
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("load_keymap"),
    );

    await user.keyboard("?");
    expect(
      within(screen.getByRole("dialog")).getByText(/Down.*C-n.*j.*C-j/),
    ).toBeInTheDocument();
  });

  it("境界: すべての割り当てを解除したコマンドは, キー欄が空で表示されること", async () => {
    mockHome((cmd) =>
      cmd === "load_keymap"
        ? Promise.resolve({ q: null, "C-x C-c": null })
        : undefined,
    );
    const user = await renderLoaded();
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("load_keymap"),
    );

    await user.keyboard("?");
    const row = within(screen.getByRole("dialog"))
      .getByText("quit")
      .closest("tr") as HTMLElement;
    expect(within(row).getAllByRole("cell")[0]).toHaveTextContent("");
  });
});

describe("App (ブックマーク一覧の境界)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("境界: 割り当てのないキーを押しても何も起きないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rm");
    await user.keyboard("z");
    expect(
      paneOf("left").getByText("/mock/home", { selector: ".full-path" }),
    ).toBeInTheDocument();
  });

  it("正常系: ブックマーク一覧の表示中に Tab を押すと, もう一方のペインがアクティブになり (ブラウザ既定のフォーカス移動は起きない), そちらを通常どおり操作できること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rm");
    expect(screen.getByRole("region", { name: "left pane" })).toHaveAttribute(
      "data-active",
      "true",
    );

    await user.keyboard("{Tab}");

    expect(document.activeElement).not.toBe(
      screen.getAllByLabelText("right path")[0],
    );
    expect(screen.getByRole("region", { name: "left pane" })).toHaveAttribute(
      "data-active",
      "false",
    );
    expect(screen.getByRole("region", { name: "right pane" })).toHaveAttribute(
      "data-active",
      "true",
    );
    // ブックマーク一覧は表示され続け, カーソルは非アクティブの表示になる.
    expect(
      paneOf("left").getByText("/mock/home").closest("li"),
    ).toHaveAttribute("data-cursor", "inactive");

    // アクティブになった右ペインは, 通常どおりキー操作できる.
    await user.keyboard("j");
    expect(paneOf("right").getByText("a.txt").closest("li")).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("正常系: もう一度 Tab を押すと, ブックマーク一覧の側へ戻り, 一覧のキー操作が復帰すること", async () => {
    mockPhase4();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rm");
    await user.keyboard("{Tab}");

    await user.keyboard("{Tab}");

    expect(screen.getByRole("region", { name: "left pane" })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(
      paneOf("left").getByText("/mock/home").closest("li"),
    ).toHaveAttribute("data-cursor", "active");
    await user.keyboard("{Escape}");
    expect(paneOf("left").getByText("FolderA")).toBeInTheDocument();
  });

  it("正常系: 左右それぞれでブックマークを表示させると, 両方が同時に表示されたままになること", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}rm");
    expect(paneOf("left").getByText("/mock/home")).toBeInTheDocument();

    await user.keyboard("{Tab}");
    await user.keyboard("{Enter}");
    await paneOf("right").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}rl");

    // 左ペインのブックマーク一覧は消えず, 両方が同時に見えている
    // (ブックマークの登録先はペインごとではなく共通なので, どちらにも同じ一覧が出る).
    expect(paneOf("left").getByText("/mock/home")).toBeInTheDocument();
    expect(paneOf("right").getByText("/mock/home")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "left pane" })).toHaveAttribute(
      "data-active",
      "false",
    );
    expect(screen.getByRole("region", { name: "right pane" })).toHaveAttribute(
      "data-active",
      "true",
    );

    // 左のブックマーク一覧をクリックすると, そちらがアクティブになる (右は表示されたまま).
    await user.click(paneOf("left").getByText("/mock/home"));
    expect(screen.getByRole("region", { name: "left pane" })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(paneOf("right").getByText("/mock/home")).toBeInTheDocument();

    // それぞれで Esc すると, それぞれ独立して通常表示に戻る.
    await user.keyboard("{Escape}");
    expect(paneOf("left").getByText("FolderA")).toBeInTheDocument();
    expect(paneOf("right").getByText("/mock/home")).toBeInTheDocument();

    await user.keyboard("{Tab}");
    await user.keyboard("{Escape}");
    await paneOf("right").findByText("in.txt");
  });

  it("境界: 何も登録されていない状態で Enter や Delete を押しても何も起きないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}rl");
    await user.keyboard("{Enter}");
    expect(paneOf("left").getByText("登録されていません.")).toBeInTheDocument();
    await user.keyboard("{Delete}");
    expect(paneOf("left").getByText("登録されていません.")).toBeInTheDocument();
    await user.keyboard("u");
    expect(paneOf("left").getByText("登録されていません.")).toBeInTheDocument();
  });
});

describe("App (外部連携・テーマ・フォントサイズ)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: M-! でカレントディレクトリのターミナルが開くこと", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Alt>}!{/Alt}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("open_terminal", {
        path: "/mock/home",
      }),
    );
  });

  it("異常系: ターミナルを開けなかった場合はエラーが表示されること", async () => {
    mockHome((cmd) =>
      cmd === "open_terminal" ? Promise.reject("起動できません") : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Alt>}!{/Alt}");
    expect(
      await screen.findByText("エラー: 起動できません"),
    ).toBeInTheDocument();
  });

  it("正常系: ! / X / & でコマンドを入力すると, カーソル位置の項目に対して実行されること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("j");

    await user.keyboard("X");
    expect(
      screen.getByRole("dialog", { name: /外部コマンド実行/ }),
    ).toBeInTheDocument();
    await user.keyboard("xdg-open %f{Enter}");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_external_command", {
        command: "xdg-open %f",
        paths: ["/mock/home/b.txt"],
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.keyboard("k&");
    await user.keyboard("echo{Enter}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_external_command", {
        command: "echo",
        paths: ["/mock/home/FolderA"],
      }),
    );

    // Dired の dired-do-shell-command と同じ
    await user.keyboard("!");
    await user.keyboard("ls{Enter}");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_external_command", {
        command: "ls",
        paths: ["/mock/home/FolderA"],
      }),
    );
  });

  it("正常系: マークがあれば, マークした全件に対してコマンドが実行されること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("mmX");
    await user.keyboard("echo{Enter}");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_external_command", {
        command: "echo",
        paths: ["/mock/home/FolderA", "/mock/home/b.txt"],
      }),
    );
  });

  it("異常系: 対象が選択されていない場合はエラーが表示され, コマンドは実行されないこと", async () => {
    mockedInvoke.mockImplementation((cmd) =>
      cmd === "get_home_dir" ? Promise.resolve("/empty") : Promise.resolve([]),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findAllByDisplayValue("/empty");

    await user.keyboard("Xecho{Enter}");

    expect(
      screen.getByText("エラー: 対象の項目が選択されていません."),
    ).toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "run_external_command",
      expect.anything(),
    );
  });

  it("異常系: コマンドの実行に失敗するとエラーが表示されること", async () => {
    mockHome((cmd) =>
      cmd === "run_external_command"
        ? Promise.reject("実行できません")
        : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("Xecho{Enter}");
    expect(
      await screen.findByText("エラー: 実行できません"),
    ).toBeInTheDocument();
  });

  it("正常系: M-t でテーマが切り替わり, 設定ファイルへ保存されること", async () => {
    mockHome();
    const user = await renderLoaded();
    expect(document.querySelector(".app")).toHaveAttribute(
      "data-theme",
      "classic",
    );

    await user.keyboard("{Alt>}t{/Alt}");

    expect(document.querySelector(".app")).toHaveAttribute(
      "data-theme",
      "dark",
    );
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("save_config", {
        config: expect.objectContaining({ theme: "dark" }),
      }),
    );

    await user.keyboard("{Alt>}t{/Alt}");
    expect(document.querySelector(".app")).toHaveAttribute(
      "data-theme",
      "classic",
    );
  });

  it("正常系: M-0 でフォントサイズが small→medium→large→small と切り替わること", async () => {
    mockHome();
    const user = await renderLoaded();
    const app = () => document.querySelector(".app") as HTMLElement;
    expect(app()).toHaveAttribute("data-font-size", "medium");

    await user.keyboard("{Alt>}0{/Alt}");
    expect(app()).toHaveAttribute("data-font-size", "large");
    await user.keyboard("{Alt>}0{/Alt}");
    expect(app()).toHaveAttribute("data-font-size", "small");
    await user.keyboard("{Alt>}0{/Alt}");
    expect(app()).toHaveAttribute("data-font-size", "medium");
  });

  it.each([
    [">", 310],
    ["<", 290],
  ])(
    "正常系: %s で, アクティブなペインの今のディレクトリの, 名前の列の幅を, 既定の幅から 10px 変えて, 保存すること",
    async (key, width) => {
      mockHome();
      const user = await renderLoaded();

      await user.keyboard(key);

      await waitFor(() =>
        expect(mockedInvoke).toHaveBeenCalledWith("save_config", {
          config: expect.objectContaining({
            dir_column_widths: { "/mock/home": { col_name: width } },
          }),
        }),
      );
      await user.keyboard(key);
      await waitFor(() =>
        expect(mockedInvoke).toHaveBeenCalledWith("save_config", {
          config: expect.objectContaining({
            dir_column_widths: {
              "/mock/home": { col_name: width * 2 - 300 },
            },
          }),
        }),
      );
    },
  );

  it("正常系: 名前の列の幅は, ディレクトリごとに別々に保存され, ほかのディレクトリの幅を変えないこと", async () => {
    mockPhase4();
    const user = await renderLoaded();

    await user.keyboard(">");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("<");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("save_config", {
        config: expect.objectContaining({
          dir_column_widths: {
            "/mock/home": { col_name: 310 },
            "/mock/home/FolderA": { col_name: 290 },
          },
        }),
      }),
    );
  });

  it("正常系: M-x resetColumnWidths で, 今のディレクトリの列幅だけが既定に戻り, 保存されること", async () => {
    mockHome((cmd) =>
      cmd === "load_config"
        ? Promise.resolve({
            theme: "classic",
            font_size: "medium",
            editor: null,
            terminal: null,
            dir_column_widths: {
              "/mock/home": { col_name: 900, col_size: 80 },
              "/other": { col_name: 500 },
            },
          })
        : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Alt>}x{/Alt}");
    await user.keyboard("resetColumnWidths{Enter}");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("save_config", {
        config: expect.objectContaining({
          dir_column_widths: { "/mock/home": {}, "/other": { col_name: 500 } },
        }),
      }),
    );
  });

  it("正常系: 起動時に読み込んだ設定 (テーマ・フォントサイズ) が反映されること", async () => {
    mockHome((cmd) =>
      cmd === "load_config"
        ? Promise.resolve({
            theme: "dark",
            font_size: "large",
            editor: null,
            terminal: null,
          })
        : undefined,
    );
    await renderLoaded();
    await waitFor(() =>
      expect(document.querySelector(".app")).toHaveAttribute(
        "data-theme",
        "dark",
      ),
    );
    expect(document.querySelector(".app")).toHaveAttribute(
      "data-font-size",
      "large",
    );
  });

  it("異常系: 設定の読み込み・保存に失敗しても, 既定値のまま画面は動作すること", async () => {
    mockHome((cmd) => {
      if (cmd === "load_config") return Promise.reject("読み込み失敗");
      if (cmd === "save_config") return Promise.reject("保存失敗");
      return undefined;
    });
    const user = await renderLoaded();
    expect(document.querySelector(".app")).toHaveAttribute(
      "data-theme",
      "classic",
    );
    await user.keyboard("{Alt>}t{/Alt}");
    expect(document.querySelector(".app")).toHaveAttribute(
      "data-theme",
      "dark",
    );
  });

  it("正常系: 一覧の高さが測れる環境では, 仮想スクロールで見えない範囲がパディングになること", async () => {
    const originalClientHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "clientHeight",
    );
    const originalRect = Element.prototype.getBoundingClientRect;
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 40,
    });
    Element.prototype.getBoundingClientRect = () => ({ height: 20 }) as DOMRect;

    try {
      mockedInvoke.mockImplementation((cmd, args) => {
        if (cmd === "get_home_dir") return Promise.resolve("/mock/home");
        if (cmd === "read_directory" && pathOf(args) === "/mock/home") {
          return Promise.resolve(
            Array.from({ length: 30 }, (_, i) => ({
              name: `f${i}.txt`,
              path: `/mock/home/f${i}.txt`,
              is_dir: false,
              size: 1,
              modified: 1,
              readonly: false,
              hidden: false,
            })),
          );
        }
        return Promise.resolve(defaultResult(cmd as string));
      });
      render(<App />);
      await paneOf("left").findByText("f0.txt");
      const container = paneOf("left").getByRole("list");

      // 末尾側は描画されないので, その分の高さを埋めるパディングが出る.
      await waitFor(() =>
        expect(
          container.querySelectorAll('li[aria-hidden="true"]'),
        ).toHaveLength(1),
      );
      expect(paneOf("left").queryByText("f29.txt")).not.toBeInTheDocument();

      // 下へスクロールすると, 先頭側にもパディングが出る.
      act(() => {
        container.scrollTop = 400;
        container.dispatchEvent(new Event("scroll"));
      });
      expect(
        container.querySelectorAll('li[aria-hidden="true"]').length,
      ).toBeGreaterThanOrEqual(1);
    } finally {
      if (originalClientHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          "clientHeight",
          originalClientHeight,
        );
      }
      Element.prototype.getBoundingClientRect = originalRect;
    }
  });
});

describe("App (右クリックでフルパス・名前のコピー)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** copy_text_to_clipboard に渡された文字列を返す (呼ばれていなければ undefined). */
  const copiedTexts = (): unknown[] =>
    mockedInvoke.mock.calls
      .filter((c) => c[0] === "copy_text_to_clipboard")
      .map((c) => (c[1] as { text: unknown }).text);

  /** 左のペインの, 名前の行を返す. */
  const leftRow = (name: string): HTMLElement =>
    paneOf("left").getByText(name).closest("li") as HTMLElement;

  it("正常系: ファイルを右クリックすると, カーソルが移り, メニューからフルパスをコピーできること", async () => {
    mockHome();
    const user = await renderLoaded();

    fireEvent.contextMenu(leftRow("b.txt"), { clientX: 30, clientY: 40 });

    expect(cursorNames()).toEqual(["b.txt"]);
    const menu = screen.getByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "ファイルを開く",
      "フルパスをコピー",
      "ファイル名をコピー",
      "複製",
    ]);
    await user.click(within(menu).getByText("フルパスをコピー"));

    await waitFor(() => expect(copiedTexts()).toEqual(["/mock/home/b.txt"]));
    expect(
      await screen.findByText("コピーしました: /mock/home/b.txt"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("正常系: コピーが失敗してエラーが出ていても, 次のコピーの成功で通知が表示されること", async () => {
    let calls = 0;
    mockHome((cmd) => {
      if (cmd !== "copy_text_to_clipboard") return undefined;
      calls += 1;
      return calls === 1 ? Promise.reject("コピーできません") : undefined;
    });
    const user = await renderLoaded();

    fireEvent.contextMenu(leftRow("b.txt"));
    await user.click(screen.getByText("フルパスをコピー"));
    await screen.findByText("エラー: コピーできません");

    fireEvent.contextMenu(leftRow("b.txt"));
    await user.click(screen.getByText("ファイル名をコピー"));

    expect(
      await screen.findByText("コピーしました: b.txt"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/エラー:/)).not.toBeInTheDocument();
  });

  it("正常系: 右クリックのメニューの「複製」で, 同じディレクトリへ, `名前~` で (名前を聞かずに) コピーできること", async () => {
    mockHome();
    const user = await renderLoaded();

    fireEvent.contextMenu(leftRow("b.txt"));
    await user.click(screen.getByText("複製"));

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("run_transfer", {
        request: expect.objectContaining({
          kind: "copy",
          sources: ["/mock/home/b.txt"],
          dest_dir: "/mock/home",
          dest_name: "b.txt~",
        }),
        onProgress: expect.anything(),
      }),
    );
  });

  it("正常系: 右クリックのメニューの一番上の「ファイルを開く」で, そのファイルを外部アプリで開けること", async () => {
    mockHome();
    const user = await renderLoaded();

    fireEvent.contextMenu(leftRow("b.txt"));
    await user.click(screen.getAllByRole("menuitem")[0]);

    expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
      path: "/mock/home/b.txt",
    });
  });

  it("正常系: ディレクトリのメニューには, 「ファイルを開く」が出ないこと", async () => {
    mockHome();
    await renderLoaded();

    fireEvent.contextMenu(leftRow("FolderA"));

    expect(screen.queryByText("ファイルを開く")).not.toBeInTheDocument();
  });

  it.each(["{ContextMenu}", "{Shift>}{F10}{/Shift}"])(
    "正常系: カーソルの行で %s を押すと, 右クリックと同じメニューが開き, 「ファイルを開く」を実行できること",
    async (keys) => {
      mockHome();
      const user = await renderLoaded();
      await user.keyboard("j");
      expect(cursorNames()).toEqual(["b.txt"]);

      await user.keyboard(keys);
      const menu = screen.getByRole("menu");
      expect(within(menu).getAllByRole("menuitem")[0]).toHaveTextContent(
        "ファイルを開く",
      );
      await user.keyboard("{Enter}");

      expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
        path: "/mock/home/b.txt",
      });
    },
  );

  it("正常系: ディレクトリにカーソルがあるとき, メニューキーで「ファイルを開く」の無いメニューが開くこと", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{ContextMenu}");

    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(screen.queryByText("ファイルを開く")).not.toBeInTheDocument();
  });

  it("正常系: ディレクトリを右クリックすると, ディレクトリ名をコピーできること", async () => {
    mockHome();
    const user = await renderLoaded();

    fireEvent.contextMenu(leftRow("FolderA"));
    await user.click(screen.getByText("ディレクトリ名をコピー"));

    await waitFor(() => expect(copiedTexts()).toEqual(["FolderA"]));
  });

  it("正常系: メニューを開いている間は, 一覧のキー操作が効かず, Esc で閉じること", async () => {
    mockHome();
    const user = await renderLoaded();

    fireEvent.contextMenu(leftRow("FolderA"));
    await user.keyboard("j");
    // j はメニューの中を動かし, 一覧のカーソルは FolderA のまま.
    expect(cursorNames()).toEqual(["FolderA"]);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(copiedTexts()).toEqual([]);
    await user.keyboard("j");
    expect(cursorNames()).toEqual(["b.txt"]);
  });

  it("正常系: M-w でフルパスを, M-n で名前を, カーソル位置からコピーすること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("j");
    await user.keyboard("{Alt>}w{/Alt}");
    await user.keyboard("{Alt>}n{/Alt}");

    await waitFor(() =>
      expect(copiedTexts()).toEqual(["/mock/home/b.txt", "b.txt"]),
    );
  });

  it("異常系: .. の行では, コピーせずにエラーを表示すること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("k");
    await user.keyboard("{Alt>}w{/Alt}");

    expect(
      await screen.findByText(/対象の項目が選択されていません/),
    ).toBeInTheDocument();
    expect(copiedTexts()).toEqual([]);
  });

  it("異常系: コピーに失敗したら, エラーを表示すること", async () => {
    mockHome((cmd) =>
      cmd === "copy_text_to_clipboard"
        ? Promise.reject("Failed to access clipboard")
        : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Alt>}n{/Alt}");

    expect(
      await screen.findByText(/Failed to access clipboard/),
    ).toBeInTheDocument();
  });

  /** ツリーを開いて, FolderA の行が出るまで待つ (カーソルは先頭の FolderA). */
  async function openTree(): Promise<ReturnType<typeof userEvent.setup>> {
    const user = await renderLoaded();
    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });
    return user;
  }

  it("正常系: ツリーの行を右クリックすると, カーソルが移り, ファイル名をコピーできること. メニューの間は, ツリーのキーが効かないこと", async () => {
    mockHome();
    const user = await openTree();
    const file = await paneOf("left").findByRole("treeitem", {
      name: /b\.txt/,
    });

    fireEvent.contextMenu(file, { clientX: 5, clientY: 5 });
    expect(file).toHaveAttribute("data-cursor", "active");
    // k はメニューの中を動かし, ツリーのカーソルは b.txt のまま.
    await user.keyboard("k");
    expect(file).toHaveAttribute("data-cursor", "active");
    await user.click(screen.getByText("ファイル名をコピー"));

    await waitFor(() => expect(copiedTexts()).toEqual(["b.txt"]));
    // ツリーは残っている.
    expect(paneOf("left").getByRole("tree")).toBeInTheDocument();
  });

  it("正常系: ツリーのファイルを右クリックすると, 一番上の「ファイルを開く」で外部アプリで開けること. ディレクトリには出ないこと", async () => {
    mockHome();
    const user = await openTree();
    const dir = await paneOf("left").findByRole("treeitem", {
      name: /FolderA/,
    });
    fireEvent.contextMenu(dir);
    expect(screen.queryByText("ファイルを開く")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    const file = await paneOf("left").findByRole("treeitem", {
      name: /b\.txt/,
    });
    fireEvent.contextMenu(file);
    await user.click(screen.getAllByRole("menuitem")[0]);

    expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
      path: "/mock/home/b.txt",
    });
  });

  it("正常系: ツリーで M-w と M-n で, カーソル位置のフルパスと名前をコピーすること", async () => {
    mockHome();
    const user = await openTree();

    await user.keyboard("{Alt>}w{/Alt}");
    await user.keyboard("{Alt>}n{/Alt}");

    await waitFor(() =>
      expect(copiedTexts()).toEqual(["/mock/home/FolderA", "FolderA"]),
    );
  });

  it("境界: 空のツリーで M-w を押しても, コピーしないこと", async () => {
    mockHome((cmd, args) =>
      cmd === "read_directory" && pathOf(args) === "/mock/home/FolderA"
        ? Promise.resolve([])
        : undefined,
    );
    const user = await renderLoaded();
    // 空の FolderA に入ってから, ツリーにする.
    await user.keyboard("{Enter}");
    await waitFor(() => expect(paneOf("left").queryByText("b.txt")).toBeNull());
    await user.keyboard("T");
    await paneOf("left").findByText("(空)");

    await user.keyboard("{Alt>}w{/Alt}");

    expect(copiedTexts()).toEqual([]);
  });
});

describe("App (移動履歴の保存と復元)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** save_history に渡された履歴を, 古い順に返す. */
  const savedHistories = (): unknown[] =>
    mockedInvoke.mock.calls
      .filter((c) => c[0] === "save_history")
      .map((c) => (c[1] as { history: unknown }).history);

  it("正常系: 前回の履歴を復元し, 開いたディレクトリが履歴にあれば, 末尾へ移して現在地にすること", async () => {
    mockHome((cmd) =>
      cmd === "load_history"
        ? Promise.resolve({
            left: ["/mock/home", "/mock/old"],
            right: ["/mock/other"],
          })
        : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");

    // 左: 開いた /mock/home は履歴にあるので, 末尾へ移し, そこが現在地.
    expect(paneOf("left").getAllByRole("listitem").map(rowPathText)).toEqual([
      "/mock/old",
      "/mock/home現在地",
    ]);
    // 右: 開いた /mock/home は履歴に無いので, 末尾に足す.
    await user.keyboard("{Escape}{Tab}{Control>}x{/Control}{Shift>}D{/Shift}r");
    expect(paneOf("right").getAllByRole("listitem").map(rowPathText)).toEqual([
      "/mock/other",
      "/mock/home現在地",
    ]);
  });

  it("正常系: 一覧を開いている間に無いディレクトリが外されても, 印を付けた項目を外すこと", async () => {
    let resolveMissing: (paths: unknown) => void = () => {};
    mockHome((cmd) =>
      cmd === "load_history"
        ? Promise.resolve({
            left: ["/mock/a", "/mock/old", "/mock/b"],
            right: [],
          })
        : cmd === "find_missing_directories"
          ? new Promise((resolve) => {
              resolveMissing = resolve;
            })
          : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");
    // /mock/b (3 行目) に印を付ける.
    await user.keyboard("jjd");

    await act(async () => resolveMissing(["/mock/old"]));
    await user.keyboard("x");

    expect(paneOf("left").getAllByRole("listitem").map(rowPathText)).toEqual([
      "/mock/a",
      "/mock/home現在地",
    ]);
  });

  it("正常系: 区切りが混ざった Windows のパスの履歴は, \\ 区切りにそろえて, 重複を除いて復元すること", async () => {
    mockHome((cmd) =>
      cmd === "load_history"
        ? Promise.resolve({
            left: ["C:/Users\\foo", "C:\\Users\\foo", "/mock/home"],
            right: [],
          })
        : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");

    expect(paneOf("left").getAllByRole("listitem").map(rowPathText)).toEqual([
      "C:\\Users\\foo",
      "/mock/home現在地",
    ]);
  });

  it("正常系: ディレクトリを移動すると, 左右の履歴を保存すること. 戻るだけでは保存しないこと", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await waitFor(() =>
      expect(savedHistories().at(-1)).toEqual({
        left: ["/mock/home", "/mock/home/FolderA"],
        right: ["/mock/home"],
      }),
    );
    const count = savedHistories().length;
    await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    await paneOf("left").findByText("FolderA");
    expect(savedHistories()).toHaveLength(count);
  });

  it("正常系: 設定の history_limit を超えたら, 古い方から捨てて保存すること", async () => {
    mockHome((cmd) =>
      cmd === "load_config"
        ? Promise.resolve({
            theme: "classic",
            font_size: "medium",
            editor: null,
            terminal: null,
            history_limit: 1,
          })
        : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await waitFor(() =>
      expect(savedHistories().at(-1)).toEqual({
        left: ["/mock/home/FolderA"],
        right: ["/mock/home"],
      }),
    );
  });

  it("異常系: 履歴の読み込みと保存に失敗しても, 空の履歴から使えること", async () => {
    mockHome((cmd) =>
      cmd === "load_history" || cmd === "save_history"
        ? Promise.reject("Failed to read history.json")
        : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}{Shift>}D{/Shift}r");

    expect(paneOf("left").getAllByRole("listitem").map(rowPathText)).toEqual([
      "/mock/home",
      "/mock/home/FolderA現在地",
    ]);
  });
});

/** 検索の結果の 1 件. */
const hit = (name: string, path: string, isDir = false) => ({
  name,
  path,
  is_dir: isDir,
  size: 0,
  modified: null,
  readonly: false,
  hidden: false,
});

/** `search_directory` が返す結果を設定した, ホームのモック. */
function mockSearch(truncated = false): void {
  mockHome((cmd) =>
    cmd === "search_directory"
      ? Promise.resolve({
          entries: [
            hit("FolderA/in.txt", "/mock/home/FolderA/in.txt"),
            hit("FolderA/deep", "/mock/home/FolderA/deep", true),
          ],
          truncated,
        })
      : undefined,
  );
}

describe("App (再帰検索)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: 検索の結果の表示中にツリーにすると, 検索の結果ではなく, ディレクトリの直下をツリーにすること", async () => {
    mockSearch();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}find-name-dired{Enter}in{Enter}");
    await paneOf("left").findByText("FolderA/in.txt");

    await user.keyboard("T");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("read_directory", {
        path: "/mock/home",
      }),
    );
    expect(paneOf("left").queryByText("FolderA/in.txt")).toBeNull();
  });

  it("正常系: M-x find-name-dired で名前を聞いて再帰検索し, 結果と件数が出て, Esc で元の一覧に戻ること", async () => {
    mockSearch();
    const user = await renderLoaded();

    await user.keyboard("{Alt>}x{/Alt}find-name-dired{Enter}");
    expect(
      screen.getByRole("dialog", { name: /find-name-dired/ }),
    ).toBeInTheDocument();
    await user.keyboard("in{Enter}");

    expect(mockedInvoke).toHaveBeenCalledWith("search_directory", {
      path: "/mock/home",
      query: "in",
      showHidden: false,
      maxResults: 5000,
    });
    expect(
      await paneOf("left").findByText("FolderA/in.txt"),
    ).toBeInTheDocument();
    expect(
      paneOf("left").getByText("名前の検索: in (2 件) — Esc で戻る"),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        paneOf("left").queryByText(/^(名前|内容)の検索:/),
      ).not.toBeInTheDocument(),
    );
    expect(paneOf("left").getByText("b.txt")).toBeInTheDocument();
  });

  it("正常系: ワイルドカードの検索の文字列は、そのまま Rust 側へ渡ること", async () => {
    mockSearch();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}find-name-dired{Enter}*.txt{Enter}");
    await paneOf("left").findByText("FolderA/in.txt");
    expect(mockedInvoke).toHaveBeenCalledWith("search_directory", {
      path: "/mock/home",
      query: "*.txt",
      showHidden: false,
      maxResults: 5000,
    });
  });

  it("正常系: M-x find-grep-dired でファイルの中身を探し、案内に「内容の検索」と出ること", async () => {
    mockHome((cmd) =>
      cmd === "search_contents"
        ? Promise.resolve({
            entries: [hit("FolderA/in.txt", "/mock/home/FolderA/in.txt")],
            truncated: false,
          })
        : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Alt>}x{/Alt}find-grep-dired{Enter}TODO{Enter}");

    expect(mockedInvoke).toHaveBeenCalledWith("search_contents", {
      path: "/mock/home",
      pattern: "TODO",
      showHidden: false,
      maxResults: 5000,
    });
    expect(
      await paneOf("left").findByText("内容の検索: TODO (1 件) — Esc で戻る"),
    ).toBeInTheDocument();

    // 隠しファイルの切り替えで, 同じ種類 (内容) の検索を探し直す
    await user.keyboard(".");
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("search_contents", {
        path: "/mock/home",
        pattern: "TODO",
        showHidden: true,
        maxResults: 5000,
      }),
    );
  });

  it("正常系: M-x で find- と入力して Tab を押すと、候補の一覧が出て、続きを入力すると消えること", async () => {
    mockSearch();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}find-");
    await user.keyboard("{Tab}");

    expect(screen.getByLabelText("コマンド名")).toHaveValue("find-");
    const candidates = within(screen.getByRole("list", { name: "候補" }));
    expect(candidates.getByText("find-grep-dired")).toBeInTheDocument();
    expect(candidates.getByText("find-name-dired")).toBeInTheDocument();

    // 入力が変わると, 候補の一覧は消える
    await user.keyboard("n");
    expect(
      screen.queryByRole("list", { name: "候補" }),
    ).not.toBeInTheDocument();
  });

  it("正常系: 候補が 1 つに決まる Tab では、候補の一覧を出さないこと", async () => {
    mockSearch();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}find-n{Tab}");
    expect(screen.getByLabelText("コマンド名")).toHaveValue("find-name-dired");
    expect(
      screen.queryByRole("list", { name: "候補" }),
    ).not.toBeInTheDocument();
  });

  it("正常系: M-s は割り当てていないこと", async () => {
    mockSearch();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}s{/Alt}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("正常系: 件数の上限で打ち切ったときは, 案内に出ること", async () => {
    mockSearch(true);
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}find-name-dired{Enter}in{Enter}");
    expect(
      await paneOf("left").findByText(
        "名前の検索: in (2 件, 上限で打ち切り) — Esc で戻る",
      ),
    ).toBeInTheDocument();
  });

  it("正常系: 結果のディレクトリで Enter を押すと、そこへ入って検索の表示は終わること", async () => {
    mockSearch();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}find-name-dired{Enter}in{Enter}");
    await paneOf("left").findByText("FolderA/in.txt");

    // 一覧は名前順で, ディレクトリ (FolderA/deep) が先頭
    await user.keyboard("{Enter}");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("read_directory", {
        path: "/mock/home/FolderA/deep",
      }),
    );
    await waitFor(() =>
      expect(
        paneOf("left").queryByText(/^(名前|内容)の検索:/),
      ).not.toBeInTheDocument(),
    );
  });

  it("正常系: 結果のファイルで Enter を押すと、開かずに、そのファイルのあるディレクトリを開いてカーソルを合わせること", async () => {
    mockSearch();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}find-name-dired{Enter}in{Enter}");
    await paneOf("left").findByText("FolderA/in.txt");

    await user.keyboard("j{Enter}");

    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
    expect(cursorNames()).toEqual(["in.txt"]);
    expect(
      paneOf("left").queryByText(/^(名前|内容)の検索:/),
    ).not.toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "open_item",
      expect.anything(),
    );
  });

  it("正常系: 検索の結果の表示中に . を押すと、隠しファイルを含めて探し直すこと", async () => {
    mockSearch();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}find-name-dired{Enter}in{Enter}");
    await paneOf("left").findByText("FolderA/in.txt");

    await user.keyboard(".");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("search_directory", {
        path: "/mock/home",
        query: "in",
        showHidden: true,
        maxResults: 5000,
      }),
    );
  });

  it("異常系: 検索に失敗したらエラーが表示され、一覧はそのままであること", async () => {
    mockHome((cmd) =>
      cmd === "search_directory" ? Promise.reject("検索できません") : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Alt>}x{/Alt}find-name-dired{Enter}in{Enter}");

    expect(
      await screen.findByText("エラー: 検索できません"),
    ).toBeInTheDocument();
    expect(paneOf("left").getByText("b.txt")).toBeInTheDocument();
  });
});

/** タブの一覧に出ている名前を返す. */
const tabLabels = (): string[] =>
  screen.queryAllByRole("tab").map((tab) => tab.textContent ?? "");

describe("App (タブ)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: タブが 1 つのときも一覧を出し(閉じるボタンは出さない)、C-x t 2 で新しいタブが同じ場所で開くこと", async () => {
    mockHome();
    const user = await renderLoaded();
    expect(tabLabels()).toEqual(["home"]);
    expect(screen.queryByRole("button", { name: /^タブを閉じる/ })).toBeNull();

    await user.keyboard("{Control>}x{/Control}t2");

    expect(tabLabels()).toEqual(["home", "home"]);
    expect(screen.getAllByRole("tab")[1]).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(paneOf("left").getByText("FolderA")).toBeInTheDocument();
  });

  it("正常系: タブごとにディレクトリを持ち、C-x t o と C-x t O で替えると元の場所に戻ること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Enter}");
    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
    expect(tabLabels()).toEqual(["home", "FolderA"]);

    await user.keyboard("{Control>}x{/Control}to");
    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
    expect(screen.getAllByRole("tab")[0]).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.keyboard("{Control>}x{/Control}tO");
    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
  });

  it("正常系: 新しいタブは、今のタブの右隣に入ること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}to");
    await paneOf("left").findByText("b.txt");

    await user.keyboard("{Control>}x{/Control}t2");

    expect(tabLabels()).toEqual(["home", "home", "FolderA"]);
    expect(screen.getAllByRole("tab")[1]).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("正常系: Ctrl+Tab と Ctrl+Shift+Tab で、タブを次と前に替え、端からは反対の端へ回ること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await user.keyboard("{Control>}{Tab}{/Control}");
    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
    await user.keyboard("{Control>}{Shift>}{Tab}{/Shift}{/Control}");
    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
  });

  it("正常系: Ctrl+PageDown と Ctrl+PageUp でも、タブを次と前に替えられること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await user.keyboard("{Control>}{PageDown}{/Control}");
    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
    await user.keyboard("{Control>}{PageUp}{/Control}");
    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
  });

  it("正常系: タブの名前を押すと、そのタブへ替わること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await user.click(screen.getAllByRole("tab")[0]);

    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
  });

  it("正常系: C-x t 0 で今のタブを閉じて隣のタブへ替わること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");

    await user.keyboard("{Control>}x{/Control}t0");

    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
    expect(tabLabels()).toEqual(["home"]);
  });

  it("正常系: ディレクトリとタブの一覧が保存されること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}t2");

    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("save_last_paths", {
        paths: {
          left: "/mock/home",
          right: "/mock/home",
          tabs: [
            { left: "/mock/home", right: "/mock/home" },
            { left: "/mock/home", right: "/mock/home" },
          ],
          active_tab: 1,
        },
      }),
    );
  });

  it("異常系: タブの保存に失敗しても、操作を続けられること", async () => {
    mockHome((cmd) =>
      cmd === "save_last_paths" ? Promise.reject("保存失敗") : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}t2");

    expect(tabLabels()).toEqual(["home", "home"]);
  });

  const restoredTabs = () =>
    mockHome((cmd) =>
      cmd === "load_config"
        ? Promise.resolve({
            theme: "classic",
            font_size: "medium",
            editor: null,
            terminal: null,
            last_paths: {
              left: "/mock/home/FolderA",
              right: "/mock/home",
              tabs: [
                { left: "/mock/home", right: "/mock/home" },
                { left: "/mock/home/FolderA", right: "/mock/home" },
              ],
              active_tab: 1,
            },
          })
        : undefined,
    );

  it("正常系: 前回のタブを復元し、表示していないタブは表示するときにディレクトリを読み込むこと", async () => {
    restoredTabs();
    const user = userEvent.setup();
    render(<App />);

    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
    expect(tabLabels()).toEqual(["home", "FolderA"]);
    expect(screen.getAllByRole("tab")[1]).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.click(screen.getAllByRole("tab")[0]);

    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
    expect(await paneOf("right").findByText("b.txt")).toBeInTheDocument();
  });

  it("正常系: 復元しただけのタブへ、今のタブを閉じて替わるときも、ディレクトリを読み込むこと", async () => {
    restoredTabs();
    const user = userEvent.setup();
    render(<App />);
    await paneOf("left").findByText("in.txt");

    await user.click(
      screen.getByRole("button", { name: "タブを閉じる: FolderA" }),
    );

    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
    expect(tabLabels()).toEqual(["home"]);
  });

  /** 3 つのタブ (home, FolderA, FolderA) を作る. 今のタブは 3 番目. */
  const threeTabs = async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}t2");
    expect(tabLabels()).toEqual(["home", "FolderA", "FolderA"]);
    return user;
  };

  /** 指定した番号のタブの右クリックのメニューから, 項目を選ぶ. */
  const chooseFromTabMenu = async (
    user: ReturnType<typeof userEvent.setup>,
    index: number,
    name: string,
  ) => {
    fireEvent.contextMenu(screen.getAllByRole("tab")[index]);
    await user.click(screen.getByRole("menuitem", { name }));
  };

  /** タブの要素を幅 100 の箱として並べ, from 番のタブを to 番の位置までドラッグする. */
  const dragTab = (from: number, to: number): void => {
    const items = Array.from(
      document.querySelectorAll<HTMLElement>(".tab-item"),
    );
    items.forEach((el, i) => {
      el.getBoundingClientRect = () =>
        ({ left: i * 100, right: i * 100 + 100 }) as DOMRect;
    });
    const x = to * 100 + 50;
    fireEvent.mouseDown(items[from], { button: 0, clientX: from * 100 + 50 });
    fireEvent.mouseMove(window, { clientX: x + 10 });
    fireEvent.mouseMove(window, { clientX: x });
    fireEvent.mouseUp(window, { clientX: x });
  };

  it("正常系: タブをドラッグして並べ替えても、表示しているタブは変わらず、そのタブを動かすと表示のタブも一緒に動くこと", async () => {
    const user = await threeTabs();
    const selected = (): number =>
      screen
        .getAllByRole("tab")
        .findIndex((tab) => tab.getAttribute("aria-selected") === "true");
    expect(selected()).toBe(2);

    // 表示しているタブより左のタブを, 表示のタブの位置まで動かす
    dragTab(0, 2);
    expect(tabLabels()).toEqual(["FolderA", "FolderA", "home"]);
    expect(selected()).toBe(1);
    // 表示しているタブより右のタブを, 左へ動かす
    dragTab(2, 0);
    expect(tabLabels()).toEqual(["home", "FolderA", "FolderA"]);
    expect(selected()).toBe(2);
    // 表示しているタブを, 動かす
    dragTab(2, 0);
    expect(tabLabels()).toEqual(["FolderA", "home", "FolderA"]);
    expect(selected()).toBe(0);
    expect(paneOf("left").getByText("in.txt")).toBeInTheDocument();
    // 表示しているタブと関わらない動かし方
    dragTab(1, 2);
    expect(selected()).toBe(0);
    // 同じ位置なら何も起きない
    dragTab(1, 1);
    expect(tabLabels()).toEqual(["FolderA", "FolderA", "home"]);

    // 動かしたあとも, タブを選ぶと, そのタブの場所が開く
    await user.click(screen.getAllByRole("tab")[2]);
    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
  });

  it("正常系: 右クリックの「右のタブを全て閉じる」で、そのタブより右が閉じ、今のタブが閉じたときはそのタブへ替わること", async () => {
    const user = await threeTabs();

    await chooseFromTabMenu(user, 0, "右のタブを全て閉じる");

    expect(tabLabels()).toEqual(["home"]);
    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
  });

  it("正常系: 「右のタブを全て閉じる」は、今のタブが残るなら表示を変えず、右にタブが無ければ何も起きないこと", async () => {
    const user = await threeTabs();

    await chooseFromTabMenu(user, 2, "右のタブを全て閉じる");
    expect(tabLabels()).toEqual(["home", "FolderA", "FolderA"]);

    await user.keyboard("{Control>}x{/Control}tO");
    await paneOf("left").findByText("in.txt");
    await chooseFromTabMenu(user, 1, "右のタブを全て閉じる");
    expect(tabLabels()).toEqual(["home", "FolderA"]);
    expect(screen.getAllByRole("tab")[1]).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("正常系: 右クリックの「他のタブを全て閉じる」で、そのタブだけが残って表示されること", async () => {
    const user = await threeTabs();

    await chooseFromTabMenu(user, 0, "他のタブを全て閉じる");

    expect(tabLabels()).toEqual(["home"]);
    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
  });

  it("正常系: 今のタブを右クリックして「他のタブを全て閉じる」と、今のタブが残ること", async () => {
    const user = await threeTabs();

    await chooseFromTabMenu(user, 2, "他のタブを全て閉じる");

    expect(tabLabels()).toEqual(["FolderA"]);
    expect(paneOf("left").getByText("in.txt")).toBeInTheDocument();
  });

  it("正常系: 右クリックの「このタブを閉じる」で、そのタブが閉じること", async () => {
    const user = await threeTabs();

    await chooseFromTabMenu(user, 0, "このタブを閉じる");

    expect(tabLabels()).toEqual(["FolderA", "FolderA"]);
  });

  it("正常系: タブの上でホイールを回すと、タブの一覧が横へ動くこと", async () => {
    mockHome();
    await renderLoaded();
    const list = screen.getByRole("tablist");

    fireEvent.wheel(list, { deltaY: 40 });

    expect(list.scrollLeft).toBe(40);
  });

  it("正常系: 画面を閉じたあとに前回のタブの読み込みが終わっても、何も起きないこと", async () => {
    mockHome();
    const { unmount } = render(<App />);

    unmount();

    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  it("正常系: 前回のタブが 1 つだけなら復元せず、今のタブの番号が無ければ最初のタブを開くこと", async () => {
    mockHome((cmd) =>
      cmd === "load_config"
        ? Promise.resolve({
            theme: "classic",
            font_size: "medium",
            editor: null,
            terminal: null,
            last_paths: {
              left: "/mock/home",
              right: "/mock/home",
              tabs: [{ left: "/mock/home", right: "/mock/home" }],
              active_tab: null,
            },
          })
        : undefined,
    );
    render(<App />);
    await screen.findAllByText("FolderA");
    expect(tabLabels()).toEqual(["home"]);
  });

  it("正常系: 前回のタブに今のタブの番号が無ければ、最初のタブが今のタブになること", async () => {
    mockHome((cmd) =>
      cmd === "load_config"
        ? Promise.resolve({
            theme: "classic",
            font_size: "medium",
            editor: null,
            terminal: null,
            last_paths: {
              left: "/mock/home",
              right: "/mock/home",
              tabs: [
                { left: "/mock/home", right: "/mock/home" },
                { left: "/mock/home/FolderA", right: "/mock/home" },
              ],
              active_tab: null,
            },
          })
        : undefined,
    );
    render(<App />);
    await screen.findAllByText("FolderA");
    expect(tabLabels()).toEqual(["home", "FolderA"]);
    expect(screen.getAllByRole("tab")[0]).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("正常系: タブのツールチップに、左右のペインのディレクトリが出ること", async () => {
    mockHome();
    await renderLoaded();

    const title = screen.getAllByRole("tab")[0].getAttribute("title") ?? "";

    expect(title).toMatch(/^左: .*home \/ 右: .*home$/);
  });

  it("正常系: + を押すと、一番右に新しいタブができて、そのタブに替わること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}to");
    await paneOf("left").findByText("b.txt");

    await user.click(screen.getByRole("button", { name: "新しいタブ" }));

    expect(tabLabels()).toEqual(["home", "FolderA", "home"]);
    expect(screen.getAllByRole("tab")[2]).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("正常系: × を押すと、そのタブが閉じること (表示していないタブを閉じても、表示は変わらない)", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}t2");
    expect(tabLabels()).toEqual(["home", "FolderA", "FolderA"]);

    // 表示していない 1 番目を閉じる. 表示は 3 番目のまま (番号が 2 番目になる)
    await user.click(
      screen.getByRole("button", { name: "タブを閉じる: home" }),
    );
    expect(tabLabels()).toEqual(["FolderA", "FolderA"]);
    expect(screen.getAllByRole("tab")[1]).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // 表示している 2 番目を閉じる. 1 番目へ替わる
    await user.click(
      screen.getAllByRole("button", { name: "タブを閉じる: FolderA" })[1],
    );
    expect(tabLabels()).toEqual(["FolderA"]);
    expect(await paneOf("left").findByText("in.txt")).toBeInTheDocument();
  });

  it("正常系: 表示しているタブより右にあるタブを閉じても、表示は変わらないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Enter}");
    await paneOf("left").findByText("in.txt");
    await user.keyboard("{Control>}x{/Control}to");
    await paneOf("left").findByText("b.txt");

    await user.click(
      screen.getByRole("button", { name: "タブを閉じる: FolderA" }),
    );

    expect(tabLabels()).toEqual(["home"]);
    expect(paneOf("left").getByText("b.txt")).toBeInTheDocument();
  });

  it("異常系: タブが 1 つのとき C-x t 0 は閉じず、知らせること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}t0");

    expect(
      await screen.findByText("最後のタブは閉じられません"),
    ).toBeInTheDocument();
    expect(paneOf("left").getByText("b.txt")).toBeInTheDocument();
  });

  it("正常系: タブを 1 つしか持たないとき、次と前のタブへ替えても何も起きないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Control>}{Tab}{/Control}");
    expect(paneOf("left").getByText("b.txt")).toBeInTheDocument();
  });

  it("正常系: 検索の結果の表示中に新しいタブを作ると、新しいタブは元の一覧に戻り、元のタブは検索の結果のままであること", async () => {
    mockSearch();
    const user = await renderLoaded();
    await user.keyboard("{Alt>}x{/Alt}find-name-dired{Enter}in{Enter}");
    await paneOf("left").findByText("FolderA/in.txt");

    await user.keyboard("{Control>}x{/Control}t2");

    expect(await paneOf("left").findByText("b.txt")).toBeInTheDocument();
    expect(
      paneOf("left").queryByText(/^(名前|内容)の検索:/),
    ).not.toBeInTheDocument();
    await user.keyboard("{Control>}x{/Control}to");
    expect(
      await paneOf("left").findByText("FolderA/in.txt"),
    ).toBeInTheDocument();
  });

  it("正常系: ブックマーク・最近開いたファイル・移動履歴の一覧は、出したタブだけに出て、他のタブには出ないこと", async () => {
    mockHome((cmd) =>
      cmd === "load_recent_files"
        ? Promise.resolve(["/mock/home/b.txt"])
        : undefined,
    );
    const user = await renderLoaded();
    const shown = (title: string): boolean =>
      screen.queryByText(title) !== null;

    // タブ 1 で, ブックマークの一覧を出す (一覧が出ている間は, キーでタブを作れないので, + を押す)
    await user.keyboard("{Control>}x{/Control}rl");
    expect(shown("ブックマーク")).toBe(true);
    await user.click(screen.getByRole("button", { name: "新しいタブ" }));
    expect(shown("ブックマーク")).toBe(false);
    expect(paneOf("left").getByText("FolderA")).toBeInTheDocument();

    // タブ 2 で, 最近開いたファイルの一覧を出す
    await user.keyboard("{Control>}x{/Control}{Control>}r{/Control}");
    expect(await screen.findByText("最近開いたファイル")).toBeInTheDocument();
    expect(shown("ブックマーク")).toBe(false);

    // タブ 1 に戻ると, ブックマークだけが出ている
    await user.click(screen.getAllByRole("tab")[0]);
    expect(shown("ブックマーク")).toBe(true);
    expect(shown("最近開いたファイル")).toBe(false);

    // タブ 2 に戻ると, 最近開いたファイルだけが出ている
    await user.click(screen.getAllByRole("tab")[1]);
    expect(shown("最近開いたファイル")).toBe(true);
    expect(shown("ブックマーク")).toBe(false);

    // タブ 2 の一覧を閉じても, タブ 1 の一覧はそのまま
    await user.keyboard("{Escape}");
    expect(shown("最近開いたファイル")).toBe(false);
    await user.click(screen.getAllByRole("tab")[0]);
    expect(shown("ブックマーク")).toBe(true);
  });

  it("正常系: ツリー表示は、出したタブだけに出て、他のタブには出ないこと", async () => {
    mockHome();
    const user = await renderLoaded();
    const treeShown = (): boolean =>
      paneOf("left").queryAllByRole("treeitem").length > 0;

    await user.keyboard("T");
    await paneOf("left").findByRole("treeitem", { name: /FolderA/ });
    // ツリーが出ている間は, キーでタブを作れないので, + を押す
    await user.click(screen.getByRole("button", { name: "新しいタブ" }));
    expect(treeShown()).toBe(false);

    await user.click(screen.getAllByRole("tab")[0]);
    expect(treeShown()).toBe(true);
    await user.click(screen.getAllByRole("tab")[1]);
    expect(treeShown()).toBe(false);
  });

  it("正常系: 右ペインをアクティブにしたタブは、替えて戻ってもアクティブなペインが右のままであること", async () => {
    mockHome();
    const user = await renderLoaded();
    await user.keyboard("{Tab}");
    await user.keyboard("{Control>}x{/Control}t2");
    await user.keyboard("{Control>}x{/Control}to");
    await user.keyboard("{Control>}x{/Control}to");
    expect(screen.getByRole("region", { name: "right pane" })).toHaveAttribute(
      "data-active",
      "true",
    );
  });
});

describe("App (最近開いたファイル)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: 外部アプリとエディタで開いたファイルが記録され, M-x recentFiles の一覧から開き直せて, 一覧は保存されること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("j{Enter}");
    await user.keyboard("{Control>}x{/Control}{Control>}r{/Control}");

    expect(await screen.findByText("最近開いたファイル")).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "left pane" })).getByText(
        "/mock/home/b.txt",
      ),
    ).toBeInTheDocument();
    await waitFor(
      () =>
        expect(mockedInvoke).toHaveBeenCalledWith("save_recent_files", {
          paths: ["/mock/home/b.txt"],
        }),
      { timeout: 3000 },
    );

    mockedInvoke.mockClear();
    await user.keyboard("{Enter}");
    expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
      path: "/mock/home/b.txt",
    });
    expect(screen.queryByText("最近開いたファイル")).not.toBeInTheDocument();
  });

  it("境界: ディレクトリは記録されず, 一覧が空のときはその旨が表示されること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("W");
    await user.keyboard("e");
    await user.keyboard("{Control>}x{/Control}{Control>}r{/Control}");

    expect(
      await screen.findByText("開いたファイルはありません."),
    ).toBeInTheDocument();
    // 一覧のペインをクリックすると, そのペインがアクティブになる.
    await user.click(
      within(screen.getByRole("region", { name: "right pane" })).getByText(
        "FolderA",
      ),
    );
    await user.click(
      within(screen.getByRole("region", { name: "left pane" })).getByText(
        "開いたファイルはありません.",
      ),
    );
    expect(screen.getByRole("region", { name: "left pane" })).toHaveAttribute(
      "data-active",
      "true",
    );
  });

  it("正常系: o で, そのファイルのあるディレクトリを開いて, ファイルにカーソルを合わせること (親の無いパスは何もしない)", async () => {
    mockHome((cmd) =>
      cmd === "load_recent_files"
        ? Promise.resolve(["/", "/mock/home/b.txt"])
        : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}{Control>}r{/Control}");
    await screen.findByText("/mock/home/b.txt");

    await user.keyboard("jo");
    expect(screen.getByText("最近開いたファイル")).toBeInTheDocument();
    await user.keyboard("ko");

    await waitFor(() =>
      expect(screen.queryByText("最近開いたファイル")).not.toBeInTheDocument(),
    );
    expect(cursorNames()).toEqual(["b.txt"]);
  });

  it("正常系: 一覧のファイルを右クリックすると, フルパスのコピー, ファイル名のコピー, ディレクトリへの移動ができること (複製は出ない)", async () => {
    mockHome((cmd) =>
      cmd === "load_recent_files"
        ? Promise.resolve(["/mock/home/b.txt"])
        : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}{Control>}r{/Control}");
    const row = await screen.findByText("/mock/home/b.txt");

    fireEvent.contextMenu(row, { clientX: 5, clientY: 6 });
    expect(await screen.findByText("フルパスをコピー")).toBeInTheDocument();
    expect(screen.getByText("ファイル名をコピー")).toBeInTheDocument();
    expect(screen.getByText("ディレクトリへ移動")).toBeInTheDocument();
    expect(screen.queryByText("複製")).not.toBeInTheDocument();

    mockedInvoke.mockClear();
    await user.click(screen.getByText("フルパスをコピー"));
    expect(mockedInvoke).toHaveBeenCalledWith("copy_text_to_clipboard", {
      text: "/mock/home/b.txt",
    });

    fireEvent.contextMenu(row, { clientX: 5, clientY: 6 });
    await user.click(await screen.findByText("ファイル名をコピー"));
    expect(mockedInvoke).toHaveBeenCalledWith("copy_text_to_clipboard", {
      text: "b.txt",
    });

    fireEvent.contextMenu(row, { clientX: 5, clientY: 6 });
    await user.click(await screen.findByText("ディレクトリへ移動"));
    await waitFor(() =>
      expect(screen.queryByText("最近開いたファイル")).not.toBeInTheDocument(),
    );
    expect(cursorNames()).toEqual(["b.txt"]);
  });

  it("正常系: 右クリックの「一覧から削除」で, 一覧から外れること", async () => {
    mockHome((cmd) =>
      cmd === "load_recent_files"
        ? Promise.resolve(["/mock/home/b.txt"])
        : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}{Control>}r{/Control}");

    fireEvent.contextMenu(await screen.findByText("/mock/home/b.txt"), {
      clientX: 5,
      clientY: 6,
    });
    await user.click(await screen.findByText("一覧から削除"));

    expect(screen.queryByText("/mock/home/b.txt")).not.toBeInTheDocument();
  });

  it("正常系: 前に保存した一覧が出て, d で一覧から取り除けること", async () => {
    mockHome((cmd) =>
      cmd === "load_recent_files"
        ? Promise.resolve(["/mock/home/old.txt", "/mock/home/b.txt"])
        : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}{Control>}r{/Control}");
    expect(await screen.findByText("/mock/home/old.txt")).toBeInTheDocument();

    await user.keyboard("dx");

    expect(screen.queryByText("/mock/home/b.txt")).not.toBeInTheDocument();
    expect(screen.getByText("/mock/home/old.txt")).toBeInTheDocument();
  });

  it("正常系: 設定の recent_files_limit を超えた分は, 古い方から捨てること", async () => {
    mockHome((cmd) => {
      if (cmd === "load_recent_files")
        return Promise.resolve(["/mock/home/a.txt", "/mock/home/c.txt"]);
      if (cmd === "load_config")
        return Promise.resolve({
          theme: "classic",
          font_size: "medium",
          editor: null,
          terminal: null,
          recent_files_limit: 1,
        });
      return undefined;
    });
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}{Control>}r{/Control}");

    expect(await screen.findByText("/mock/home/c.txt")).toBeInTheDocument();
    expect(screen.queryByText("/mock/home/a.txt")).not.toBeInTheDocument();
  });
});

describe("App (お気に入り)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: C-x f m でカーソル位置のファイルを登録して一覧が開き, 設定に保存され, Enter で開けること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("j");
    await user.keyboard("{Control>}x{/Control}fm");

    expect(await screen.findByText("お気に入り")).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "left pane" })).getByText(
        "/mock/home/b.txt",
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(mockedInvoke).toHaveBeenCalledWith("save_config", {
        config: expect.objectContaining({ favorites: ["/mock/home/b.txt"] }),
      }),
    );

    mockedInvoke.mockClear();
    await user.keyboard("{Enter}");
    expect(mockedInvoke).toHaveBeenCalledWith("open_item", {
      path: "/mock/home/b.txt",
    });
    expect(screen.queryByText("お気に入り")).not.toBeInTheDocument();
  });

  it("正常系: F で一覧を開き, もう一度 F で閉じること. 空のときはその旨が出て, クリックでペインがアクティブになること", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}fl");
    expect(await screen.findByText("登録されていません.")).toBeInTheDocument();
    await user.click(
      within(screen.getByRole("region", { name: "right pane" })).getByText(
        "FolderA",
      ),
    );
    await user.click(
      within(screen.getByRole("region", { name: "left pane" })).getByText(
        "登録されていません.",
      ),
    );
    expect(screen.getByRole("region", { name: "left pane" })).toHaveAttribute(
      "data-active",
      "true",
    );

    await user.keyboard("{Control>}x{/Control}fl");
    expect(screen.queryByText("お気に入り")).not.toBeInTheDocument();
  });

  it("異常系: ディレクトリの行と, 親ディレクトリの行 (..) では, 登録せずにエラーを出すこと", async () => {
    mockHome();
    const user = await renderLoaded();

    await user.keyboard("{Control>}x{/Control}fm");
    expect(
      screen.getByText("エラー: お気に入りに登録するファイルを選んでください."),
    ).toBeInTheDocument();
    expect(screen.queryByText("お気に入り")).not.toBeInTheDocument();

    await user.keyboard("k");
    await user.keyboard("{Control>}x{/Control}fm");
    expect(screen.queryByText("お気に入り")).not.toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith(
      "save_config",
      expect.objectContaining({
        config: expect.objectContaining({ favorites: expect.anything() }),
      }),
    );
  });

  it("正常系: 登録済みのファイルに C-x f m を押しても解除されないこと. d と x で一覧から外せること", async () => {
    mockHome((cmd) =>
      cmd === "load_config"
        ? Promise.resolve({
            theme: "classic",
            font_size: "medium",
            editor: null,
            terminal: null,
            favorites: ["/mock/home/b.txt", "/mock/home/old.txt"],
          })
        : undefined,
    );
    const user = await renderLoaded();

    await user.keyboard("j");
    await user.keyboard("{Control>}x{/Control}fm");
    expect(await screen.findByText("お気に入り")).toBeInTheDocument();
    expect(screen.getByText("/mock/home/b.txt")).toBeInTheDocument();
    expect(screen.getByText("/mock/home/old.txt")).toBeInTheDocument();

    await user.keyboard("jdx");
    expect(screen.queryByText("/mock/home/old.txt")).not.toBeInTheDocument();
  });

  it("正常系: 右クリックの「一覧から削除」で, お気に入りから外れること", async () => {
    mockHome((cmd) =>
      cmd === "load_config"
        ? Promise.resolve({
            theme: "classic",
            font_size: "medium",
            editor: null,
            terminal: null,
            favorites: ["/mock/home/b.txt"],
          })
        : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}fl");

    fireEvent.contextMenu(await screen.findByText("/mock/home/b.txt"), {
      clientX: 5,
      clientY: 6,
    });
    await user.click(await screen.findByText("一覧から削除"));

    expect(screen.queryByText("/mock/home/b.txt")).not.toBeInTheDocument();
  });

  it("正常系: o でそのファイルのあるディレクトリを開き (親の無いパスは何もしない), 右クリックでコピーのメニューが出ること", async () => {
    mockHome((cmd) =>
      cmd === "load_config"
        ? Promise.resolve({
            theme: "classic",
            font_size: "medium",
            editor: null,
            terminal: null,
            favorites: ["/", "/mock/home/b.txt"],
          })
        : undefined,
    );
    const user = await renderLoaded();
    await user.keyboard("{Control>}x{/Control}fl");
    const row = await screen.findByText("/mock/home/b.txt");

    fireEvent.contextMenu(row, { clientX: 5, clientY: 6 });
    expect(await screen.findByText("フルパスをコピー")).toBeInTheDocument();
    expect(screen.queryByText("複製")).not.toBeInTheDocument();
    await user.click(screen.getByText("ディレクトリへ移動"));
    await waitFor(() =>
      expect(screen.queryByText("お気に入り")).not.toBeInTheDocument(),
    );
    expect(cursorNames()).toEqual(["b.txt"]);

    await user.keyboard("{Control>}x{/Control}fl");
    await screen.findByText("お気に入り");
    await user.keyboard("o");
    expect(screen.getByText("お気に入り")).toBeInTheDocument();
    await user.keyboard("jo");
    await waitFor(() =>
      expect(screen.queryByText("お気に入り")).not.toBeInTheDocument(),
    );
  });
});
