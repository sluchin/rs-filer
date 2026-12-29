import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppMenu from "@/components/AppMenu";

const setup = () => {
  const handlers = {
    onNewTab: vi.fn(),
    onNewWindow: vi.fn(),
    onAbout: vi.fn(),
    onCheckForUpdates: vi.fn(),
  };
  render(<AppMenu {...handlers} />);
  return handlers;
};

describe("AppMenu", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: 「≡」を押すと, 新しいウィンドウ, 新しいタブ, 「〜について」のメニューが開くこと", async () => {
    const user = userEvent.setup();
    setup();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "メニュー" }));
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual([
      "新しいウィンドウ",
      "新しいタブ",
      "更新を確認",
      "rsfiler について",
    ]);
    expect(screen.getByRole("button", { name: "メニュー" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("正常系: 項目を選ぶと, その処理を呼んで, メニューが閉じること", async () => {
    const user = userEvent.setup();
    const { onNewTab, onNewWindow, onCheckForUpdates, onAbout } = setup();
    const button = screen.getByRole("button", { name: "メニュー" });
    await user.click(button);
    await user.click(screen.getByRole("menuitem", { name: "新しいタブ" }));
    expect(onNewTab).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await user.click(button);
    await user.click(
      screen.getByRole("menuitem", { name: "新しいウィンドウ" }),
    );
    expect(onNewWindow).toHaveBeenCalledOnce();

    await user.click(button);
    await user.click(screen.getByRole("menuitem", { name: "更新を確認" }));
    expect(onCheckForUpdates).toHaveBeenCalledOnce();

    await user.click(button);
    await user.click(
      screen.getByRole("menuitem", { name: "rsfiler について" }),
    );
    expect(onAbout).toHaveBeenCalledOnce();
  });

  it("正常系: 開いているときに「≡」をもう一度押すと, 閉じる (開き直さない)", async () => {
    const user = userEvent.setup();
    setup();
    const button = screen.getByRole("button", { name: "メニュー" });
    await user.click(button);
    await user.click(button);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("正常系: メニューの外を押すか, Esc を押すと, 閉じること", async () => {
    const user = userEvent.setup();
    setup();
    const button = screen.getByRole("button", { name: "メニュー" });
    await user.click(button);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await user.click(button);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("正常系: onCommand があれば, コピー, 切り取り, 貼り付けを新しいタブの後に出して実行すること", async () => {
    const user = userEvent.setup();
    const onCommand = vi.fn();
    render(
      <AppMenu
        onNewTab={vi.fn()}
        onNewWindow={vi.fn()}
        onAbout={vi.fn()}
        onCheckForUpdates={vi.fn()}
        onCommand={onCommand}
      />,
    );
    const button = screen.getByRole("button", { name: "メニュー" });
    await user.click(button);
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual([
      "新しいウィンドウ",
      "新しいタブ",
      "コピー",
      "切り取り",
      "貼り付け",
      "更新を確認",
      "rsfiler について",
    ]);

    await user.click(screen.getByRole("menuitem", { name: "切り取り" }));
    expect(onCommand).toHaveBeenCalledWith("cutToClipboard");
  });
});
