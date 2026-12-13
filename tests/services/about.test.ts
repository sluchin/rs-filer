import { beforeEach, describe, expect, it, vi } from "vitest";

const { getName, getVersion, listen } = vi.hoisted(() => ({
  getName: vi.fn(),
  getVersion: vi.fn(),
  listen: vi.fn(),
}));
vi.mock("@tauri-apps/api/app", () => ({ getName, getVersion }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ listen }),
}));

import { getAppInfo, onAboutRequested } from "@/services/about";

describe("about", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: getAppInfo は, 名前とバージョンを返す", async () => {
    getName.mockResolvedValue("rsfiler");
    getVersion.mockResolvedValue("0.9.0");
    await expect(getAppInfo()).resolves.toEqual({
      name: "rsfiler",
      version: "0.9.0",
    });
  });

  it("正常系: onAboutRequested は, このウィンドウの menu-about のイベントで, 引数なしで呼ぶ", async () => {
    const unlisten = vi.fn();
    listen.mockResolvedValue(unlisten);
    const handler = vi.fn();
    await expect(onAboutRequested(handler)).resolves.toBe(unlisten);
    expect(listen.mock.calls[0][0]).toBe("menu-about");
    listen.mock.calls[0][1]({ payload: null });
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith();
  });
});
