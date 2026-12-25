import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUpdate: vi.fn(),
  dismissUpdate: vi.fn(),
  openUrl: vi.fn(),
  CHECK_INTERVAL_MS: 3600000,
}));

vi.mock("@tauri-apps/api/app", () => ({
  getVersion: () => Promise.resolve("0.7.0"),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: mocks.openUrl }));
vi.mock("../../src/services/updateCheck", () => mocks);

import UpdateNotice from "../../src/components/UpdateNotice";

const UPDATE = { tag: "v0.8.0", url: "https://example.invalid/v0.8.0" };

describe("UpdateNotice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findUpdate.mockResolvedValue(UPDATE);
    mocks.openUrl.mockResolvedValue(undefined);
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
});
