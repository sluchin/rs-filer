import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUpdate: vi.fn(),
  dismissUpdate: vi.fn(),
  openUrl: vi.fn(),
  canInstallUpdate: vi.fn(),
  downloadUpdate: vi.fn(),
  CHECK_INTERVAL_MS: 3600000,
}));

vi.mock("@tauri-apps/api/app", () => ({
  getVersion: () => Promise.resolve("0.7.0"),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: mocks.openUrl }));
vi.mock("../../src/services/updateCheck", () => mocks);
vi.mock("../../src/services/tauriApi", () => mocks);

import UpdateNotice from "../../src/components/UpdateNotice";

const UPDATE = { tag: "v0.8.0", url: "https://example.invalid/v0.8.0" };

describe("UpdateNotice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findUpdate.mockResolvedValue(UPDATE);
    mocks.openUrl.mockResolvedValue(undefined);
    mocks.canInstallUpdate.mockResolvedValue(true);
    mocks.downloadUpdate.mockResolvedValue(undefined);
  });

  const show = async (enabled: boolean): Promise<void> => {
    render(<UpdateNotice enabled={enabled} />);
    await act(async () => {});
  };

  it("新しい版を知らせ, ページを開き, 閉じられる", async () => {
    await show(true);
    expect(mocks.findUpdate).toHaveBeenCalledWith("0.7.0");
    expect(screen.getByRole("status").textContent).toContain("v0.8.0");

    fireEvent.click(screen.getByText("リリースページを開く"));
    expect(mocks.openUrl).toHaveBeenCalledWith(UPDATE.url);

    mocks.openUrl.mockRejectedValue(new Error("denied"));
    fireEvent.click(screen.getByText("リリースページを開く"));
    await act(async () => {});

    fireEvent.click(screen.getByText("閉じる"));
    expect(mocks.dismissUpdate).toHaveBeenCalledWith("v0.8.0");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("更新をダウンロードし, 終了のときに入れ替えると知らせる", async () => {
    vi.useFakeTimers();
    await show(true);
    fireEvent.click(screen.getByText("更新する"));
    expect(
      screen.getByText<HTMLButtonElement>("ダウンロード中...").disabled,
    ).toBe(true);
    await act(async () => {});
    expect(screen.getByRole("status").textContent).toContain(
      "終了するときに入れ替えます",
    );
    expect(screen.queryByText("更新する")).toBeNull();

    // 知らせを閉じても, この版を「知らせない」にはしない. 調べ直しても, また出さない
    fireEvent.click(screen.getByText("閉じる"));
    expect(mocks.dismissUpdate).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(mocks.CHECK_INTERVAL_MS));
    expect(screen.queryByRole("status")).toBeNull();

    // もっと新しい版が出たら, 知らせて, 始めからダウンロードできる
    mocks.findUpdate.mockResolvedValue({ ...UPDATE, tag: "v0.9.0" });
    await act(() => vi.advanceTimersByTimeAsync(mocks.CHECK_INTERVAL_MS));
    expect(screen.getByRole("status").textContent).toContain("v0.9.0");
    expect(screen.getByText("更新する")).not.toBeNull();
    vi.useRealTimers();
  });

  it("ダウンロードできなければ知らせ, もう一度押せる", async () => {
    mocks.downloadUpdate.mockRejectedValue(new Error("bad signature"));
    await show(true);
    fireEvent.click(screen.getByText("更新する"));
    await act(async () => {});
    expect(screen.getByRole("status").textContent).toContain(
      "ダウンロードできませんでした",
    );
    fireEvent.click(screen.getByText("更新する"));
    await act(async () => {});
    expect(mocks.downloadUpdate).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByText("閉じる"));
    expect(mocks.dismissUpdate).toHaveBeenCalledWith("v0.8.0");
  });

  it("入れ替えられないアプリでは, リリースのページだけを出す", async () => {
    mocks.canInstallUpdate.mockRejectedValue(new Error("unknown"));
    await show(true);
    expect(screen.queryByText("更新する")).toBeNull();
    expect(screen.getByText("リリースページを開く")).not.toBeNull();
  });

  it("無効なら, 調べない", async () => {
    await show(false);
    expect(mocks.findUpdate).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("調べられなければ, 何も出さない", async () => {
    mocks.findUpdate.mockRejectedValue(new Error("offline"));
    await show(true);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("起動している間は, 間隔ごとに調べ直し, 消えたら止める", async () => {
    vi.useFakeTimers();
    mocks.findUpdate.mockResolvedValue(null);
    const view = render(<UpdateNotice enabled />);
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();

    mocks.findUpdate.mockResolvedValue(UPDATE);
    await act(() => vi.advanceTimersByTimeAsync(mocks.CHECK_INTERVAL_MS));
    expect(screen.getByRole("status").textContent).toContain("v0.8.0");

    view.unmount();
    mocks.findUpdate.mockClear();
    await act(() => vi.advanceTimersByTimeAsync(mocks.CHECK_INTERVAL_MS));
    expect(mocks.findUpdate).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("「更新を確認」で, 無効でも, 間隔や閉じた版を無視して調べ, 新しい版を知らせること", async () => {
    mocks.findUpdate.mockResolvedValue(null);
    const { rerender } = render(
      <UpdateNotice enabled={false} checkRequest={0} />,
    );
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
    mocks.findUpdate.mockResolvedValue(UPDATE);
    rerender(<UpdateNotice enabled={false} checkRequest={1} />);
    await act(async () => {});
    expect(mocks.findUpdate).toHaveBeenCalledWith("0.7.0", true);
    expect(screen.getByRole("status").textContent).toContain("v0.8.0");
  });

  it("「更新を確認」で, 新しい版が無ければ, 一時的に知らせ, 閉じられること", async () => {
    mocks.findUpdate.mockResolvedValue(null);
    const { rerender } = render(
      <UpdateNotice enabled={true} checkRequest={0} />,
    );
    await act(async () => {});
    rerender(<UpdateNotice enabled={true} checkRequest={1} />);
    await act(async () => {});
    expect(screen.getByRole("status").textContent).toContain(
      "新しい版はありません",
    );
    fireEvent.click(screen.getByText("閉じる"));
    expect(screen.queryByRole("status")).toBeNull();
    // 番号が変わらなければ, 調べ直さない
    mocks.findUpdate.mockClear();
    rerender(<UpdateNotice enabled={true} checkRequest={1} />);
    await act(async () => {});
    expect(mocks.findUpdate).not.toHaveBeenCalled();
  });

  it("「更新を確認」で調べられなければ, 何も出さない", async () => {
    mocks.findUpdate.mockRejectedValue(new Error("offline"));
    const { rerender } = render(
      <UpdateNotice enabled={false} checkRequest={0} />,
    );
    await act(async () => {});
    rerender(<UpdateNotice enabled={false} checkRequest={1} />);
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
  });
});
