import { render } from "@testing-library/react";
import { fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import log from "loglevel";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import {
  useFileDrag,
  type FileDragDeps,
} from "../../src/features/dragdrop/useFileDrag";

type Payload = {
  type: "enter" | "over" | "drop" | "leave";
  paths?: string[];
  position?: { x: number; y: number };
};

const webview = vi.hoisted(() => ({
  handler: (() => {}) as (event: { payload: unknown }) => void,
  stop: vi.fn(),
}));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async (handler: typeof webview.handler) => {
      webview.handler = handler;
      return webview.stop;
    },
  }),
}));
vi.mock("@crabnebula/tauri-plugin-drag", () => ({ startDrag: vi.fn() }));

const file = (path: string) => ({ path });

function panes(marks: string[] = []): FileDragDeps["panes"] {
  const state = {
    files: [file("/src/a"), file("/src/b"), file("/src/d")],
    marks,
  };
  return { left: state, right: state } as unknown as FileDragDeps["panes"];
}

function Harness(props: FileDragDeps): ReactElement {
  useFileDrag(props);
  return (
    <div>
      <div data-pane-id="left" data-dir="/src">
        <ul>
          <li className="file-row" data-parent="true">
            ..
          </li>
          <li className="file-row" data-path="/src/a" data-is-dir="false">
            a
          </li>
          <li className="file-row" data-path="/src/b" data-is-dir="false">
            b
          </li>
          <li className="file-row" data-path="/src/d" data-is-dir="true">
            d
          </li>
        </ul>
      </div>
      <div data-pane-id="right" data-dir="/">
        <ul>
          <li className="file-row" data-parent="true">
            up
          </li>
        </ul>
      </div>
      <p>outside</p>
    </div>
  );
}

/** `text` の要素の上に, ドラッグのイベントを届ける. */
function send(
  type: Payload["type"],
  element: Element | null,
  paths: string[] = [],
): void {
  document.elementFromPoint = () => element;
  webview.handler({
    payload: { type, paths, position: { x: 2, y: 4 } } satisfies Payload,
  });
}

describe("useFileDrag", () => {
  const onDrop = vi.fn();

  beforeEach(() => {
    vi.mocked(startDrag).mockResolvedValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("正常系: 行を動かすと, その行のドラッグを始めること", () => {
    const { getByText } = render(<Harness panes={panes()} onDrop={onDrop} />);

    fireEvent.mouseDown(getByText("a"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.mouseMove(window, { clientX: 2, clientY: 2 });
    expect(startDrag).not.toHaveBeenCalled();
    fireEvent.mouseMove(window, { clientX: 20, clientY: 0 });
    fireEvent.mouseMove(window, { clientX: 40, clientY: 0 });

    expect(startDrag).toHaveBeenCalledExactlyOnceWith({
      item: ["/src/a"],
      icon: expect.any(String),
      mode: "copy",
    });
  });

  it("正常系: マークした行をつかむと, マークしたものをすべて運ぶこと", () => {
    const { getByText } = render(
      <Harness panes={panes(["/src/a", "/src/b"])} onDrop={onDrop} />,
    );

    fireEvent.mouseDown(getByText("b"), { button: 0 });
    fireEvent.mouseMove(window, { clientX: 20 });

    expect(startDrag).toHaveBeenCalledWith(
      expect.objectContaining({ item: ["/src/a", "/src/b"] }),
    );
  });

  it("境界: 右ボタン, `..` の行, 行の外, 離した後は, ドラッグしないこと", () => {
    const { getByText } = render(<Harness panes={panes()} onDrop={onDrop} />);

    fireEvent.mouseDown(getByText("a"), { button: 2 });
    fireEvent.mouseDown(getByText(".."), { button: 0 });
    fireEvent.mouseDown(getByText("outside"), { button: 0 });
    fireEvent.mouseDown(getByText("a"), { button: 0 });
    fireEvent.mouseUp(window);
    fireEvent.mouseMove(window, { clientX: 20 });

    expect(startDrag).not.toHaveBeenCalled();
  });

  it("異常系: ドラッグを始められなければ, ログに残すこと", async () => {
    const error = vi.spyOn(log, "error").mockImplementation(() => {});
    vi.mocked(startDrag).mockRejectedValue("no drag");
    const { getByText } = render(<Harness panes={panes()} onDrop={onDrop} />);

    fireEvent.mouseDown(getByText("a"), { button: 0 });
    fireEvent.mouseMove(window, { clientX: 20 });

    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith("Failed to start dragging", "no drag"),
    );
  });

  it("正常系: ディレクトリの行, `..` の行, ペインへ, ドロップできること", () => {
    const { getByText } = render(<Harness panes={panes()} onDrop={onDrop} />);

    send("drop", getByText("d"), ["/other/x"]);
    send("drop", getByText(".."), ["/other/x"]);
    send("drop", getByText("a"), ["/other/x"]);
    send("drop", getByText("up"), ["/other/x"]);

    expect(onDrop.mock.calls.map((call) => call[1])).toEqual([
      "/src/d",
      "/",
      "/src",
      "/",
    ]);
  });

  it("境界: 一覧の外や, 今ある場所へのドロップは, 何もしないこと", () => {
    const { getByText } = render(<Harness panes={panes()} onDrop={onDrop} />);

    send("drop", getByText("outside"), ["/other/x"]);
    send("drop", null, ["/other/x"]);
    send("drop", getByText("a"), ["/src/a"]);
    send("drop", getByText("d"), ["/src/d"]);

    expect(onDrop).not.toHaveBeenCalled();
  });

  it("正常系: ドラッグ中は, ドロップ先を示し, 離れたら消すこと", () => {
    const { getByText } = render(<Harness panes={panes()} onDrop={onDrop} />);
    const dir = getByText("d");

    send("over", dir);
    expect(dir).toHaveAttribute("data-drop-target", "true");
    send("leave", dir);
    expect(dir).not.toHaveAttribute("data-drop-target");
    send("enter", getByText("outside"));
    expect(dir).not.toHaveAttribute("data-drop-target");
  });

  it("正常系: Windows では, 物理座標を CSS の座標にすること", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Windows");
    vi.stubGlobal("devicePixelRatio", 2);
    render(<Harness panes={panes()} onDrop={onDrop} />);
    const at = vi.fn(() => null);
    document.elementFromPoint = at;

    webview.handler({
      payload: { type: "over", position: { x: 2, y: 4 } },
    });

    expect(at).toHaveBeenCalledWith(1, 2);
    vi.unstubAllGlobals();
  });

  it("正常系: 画面を閉じると, ドロップの受け取りをやめること", async () => {
    const { unmount } = render(<Harness panes={panes()} onDrop={onDrop} />);

    unmount();

    await vi.waitFor(() => expect(webview.stop).toHaveBeenCalled());
  });
});
