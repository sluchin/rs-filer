import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  dismissUpdate,
  findUpdate,
  isNewer,
} from "../../src/services/updateCheck";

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
    await expect(findUpdate("0.7.0")).resolves.toEqual({
      tag: "v0.8.0",
      url: "https://github.com/sluchin/rs-filer/releases/tag/v0.8.0",
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/sluchin/rs-filer/releases/latest",
      expect.anything(),
    );
  });

  it("呼ぶたびに問い合わせて, 直前に公開された版も知らせる", async () => {
    vi.stubGlobal("fetch", release("v0.7.0"));
    await expect(findUpdate("0.7.0")).resolves.toBeNull();
    const fetch = release("v0.8.0");
    vi.stubGlobal("fetch", fetch);
    await expect(findUpdate("0.7.0")).resolves.not.toBeNull();
    expect(fetch).toHaveBeenCalledWith(expect.any(String), {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
  });

  it("閉じた版は, 知らせない", async () => {
    vi.stubGlobal("fetch", release("v0.8.0"));
    dismissUpdate("v0.8.0");
    await expect(findUpdate("0.7.0")).resolves.toBeNull();
  });

  it("問い合わせに失敗したら, 失敗を返す", async () => {
    vi.stubGlobal("fetch", release("v0.8.0", false));
    await expect(findUpdate("0.7.0")).rejects.toThrow("HTTP 403");
  });

  it("force なら, 閉じた版も知らせる", async () => {
    vi.stubGlobal("fetch", release("v0.8.0"));
    dismissUpdate("v0.8.0");
    await expect(findUpdate("0.7.0")).resolves.toBeNull();
    await expect(findUpdate("0.7.0", true)).resolves.toEqual({
      tag: "v0.8.0",
      url: "https://github.com/sluchin/rs-filer/releases/tag/v0.8.0",
    });
  });
});
