import { renderHook, act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAppInfo, onAboutRequested } = vi.hoisted(() => ({
  getAppInfo: vi.fn(),
  onAboutRequested: vi.fn(),
}));
vi.mock("@/services/about", () => ({ getAppInfo, onAboutRequested }));

import { useAboutMenu } from "@/hooks/useAboutMenu";

describe("useAboutMenu", () => {
  const unlisten = vi.fn();
  let requested: () => void;

  beforeEach(() => {
    vi.clearAllMocks();
    onAboutRequested.mockImplementation(async (handler: () => void) => {
      requested = handler;
      return unlisten;
    });
  });

  it("正常系: 「〜について」が選ばれたら, 名前とバージョンを読んで, onOpen に渡す", async () => {
    getAppInfo.mockResolvedValue({ name: "rsfiler", version: "0.9.0" });
    const onOpen = vi.fn();
    renderHook(() => useAboutMenu(onOpen));
    await act(async () => requested());
    expect(onOpen).toHaveBeenCalledWith({ name: "rsfiler", version: "0.9.0" });
  });

  it("異常系: 名前とバージョンを読めなくても, onOpen は呼ばない", async () => {
    getAppInfo.mockRejectedValue(new Error("no info"));
    const onOpen = vi.fn();
    renderHook(() => useAboutMenu(onOpen));
    await act(async () => requested());
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("正常系: 返す関数を呼んでも, 名前とバージョンを読んで, onOpen に渡す (「≡」のメニュー用)", async () => {
    getAppInfo.mockResolvedValue({ name: "rsfiler", version: "0.9.0" });
    const onOpen = vi.fn();
    const { result } = renderHook(() => useAboutMenu(onOpen));
    await act(async () => result.current());
    expect(onOpen).toHaveBeenCalledWith({ name: "rsfiler", version: "0.9.0" });
  });

  it("正常系: 消えるときに, 受け取りをやめる", async () => {
    const { unmount } = renderHook(() => useAboutMenu(vi.fn()));
    await act(async () => {});
    unmount();
    await act(async () => {});
    expect(unlisten).toHaveBeenCalledOnce();
  });
});
