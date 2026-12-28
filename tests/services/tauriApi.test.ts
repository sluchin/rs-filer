import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, getBundleType } = vi.hoisted(() => ({
  invoke: vi.fn(),
  getBundleType: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke,
  Channel: class {},
  convertFileSrc: vi.fn(),
}));
vi.mock("@tauri-apps/api/app", () => ({ getBundleType }));

import { canInstallUpdate, downloadUpdate } from "@/services/tauriApi";

describe("tauriApi (更新)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("正常系: パッケージから入れたアプリだけ, 入れ替えられる", async () => {
    getBundleType.mockResolvedValue("deb");
    await expect(canInstallUpdate()).resolves.toBe(true);
    getBundleType.mockResolvedValue(null);
    await expect(canInstallUpdate()).resolves.toBe(false);
  });

  it("正常系: ダウンロードをバックエンドに頼む", async () => {
    invoke.mockResolvedValue(null);
    await downloadUpdate();
    expect(invoke).toHaveBeenCalledWith("download_update");
  });
});
