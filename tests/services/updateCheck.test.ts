import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHECK_INTERVAL_MS,
  dismissUpdate,
  findUpdate,
  isNewer,
} from "../../src/services/updateCheck";

const NOW = 10 * CHECK_INTERVAL_MS;

const release = (tag: string, ok = true) =>
  vi.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 403,
    json: () => Promise.resolve({ tag_name: tag }),
  });

describe("isNewer", () => {
  it.each([
    ["v1.0.0", "0.9.9", true],
    ["v0.10.0", "0.9.0", true],
    ["v0.7.0", "0.7.0", false],
    ["v0.6.0", "0.7.0", false],
    ["latest", "0.7.0", false],
    ["v0.8.0", "dev", false],
  ])("%s と %s", (candidate, current, expected) => {
    expect(isNewer(candidate, current)).toBe(expected);
  });
});

describe("findUpdate", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("新しいリリースのタグとページを返す", async () => {
    const fetch = release("v0.8.0");
    vi.stubGlobal("fetch", fetch);
    await expect(findUpdate("0.7.0", NOW)).resolves.toEqual({
      tag: "v0.8.0",
      url: "https://github.com/sluchin/rs-filer/releases/tag/v0.8.0",
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/sluchin/rs-filer/releases/latest",
      expect.anything(),
    );
  });

  it("1 日のあいだは, 問い合わせ直さない", async () => {
    const fetch = release("v0.8.0");
    vi.stubGlobal("fetch", fetch);
    await findUpdate("0.7.0", NOW);
    await expect(findUpdate("0.7.0", NOW + 1)).resolves.not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    await findUpdate("0.7.0", NOW + CHECK_INTERVAL_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("覚えたタグが無ければ, 知らせない", async () => {
    localStorage.setItem("update.checkedAt", String(NOW));
    await expect(findUpdate("0.7.0", NOW)).resolves.toBeNull();
  });

  it("閉じた版は, 知らせない", async () => {
    vi.stubGlobal("fetch", release("v0.8.0"));
    dismissUpdate("v0.8.0");
    await expect(findUpdate("0.7.0")).resolves.toBeNull();
  });

  it("問い合わせに失敗したら, 失敗を返し, 次も問い合わせる", async () => {
    vi.stubGlobal("fetch", release("v0.8.0", false));
    await expect(findUpdate("0.7.0", NOW)).rejects.toThrow("HTTP 403");
    expect(localStorage.getItem("update.checkedAt")).toBeNull();
  });
});
