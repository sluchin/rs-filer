import { describe, it, expect, afterEach, vi } from "vitest";
import {
  getLanguage,
  initLanguage,
  languageOf,
  setLanguage,
  t,
  translateError,
  translateMessage,
} from "@/i18n";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("i18n", () => {
  afterEach(() => setLanguage("ja"));

  it("ロケールから、言語を取り出すこと (無ければ英語)", () => {
    expect(languageOf("ja-JP")).toBe("ja");
    expect(languageOf("en_US")).toBe("en");
    expect(languageOf("FR")).toBe("fr");
    expect(languageOf(undefined)).toBe("en");
  });

  it("日本語なら翻訳し、{名前} に値を入れること", () => {
    expect(getLanguage()).toBe("ja");
    expect(t("New tab")).toBe("新しいタブ");
    expect(t("About {name}", { name: "rsfiler" })).toBe("rsfiler について");
  });

  it("翻訳が無い言語と、翻訳が無い文字列は、英語のまま出すこと", () => {
    setLanguage("en");
    expect(t("About {name}", { name: "rsfiler" })).toBe("About rsfiler");
    setLanguage("ja");
    expect(t("No such text")).toBe("No such text");
    expect(t("Hello {who}")).toBe("Hello {who}");
  });

  it("値を含むバックエンドの文を、型として照合して訳すこと", () => {
    expect(
      translateMessage("The content search thread terminated abnormally: boom"),
    ).toBe("内容の検索のスレッドが異常終了: boom");
    // 型の無い文は、表のキーとして引く
    expect(translateMessage("Close")).toBe("閉じる");
    // 合う型が無ければ、そのまま
    expect(translateMessage("Something else (x)")).toBe("Something else (x)");
    setLanguage("en");
    expect(translateMessage("Could not get the home directory.")).toBe(
      "Could not get the home directory.",
    );
  });

  it("バックエンドの言語を使うこと (取れなければ、そのまま)", async () => {
    vi.mocked(invoke).mockResolvedValueOnce("en");
    await initLanguage();
    expect(getLanguage()).toBe("en");
    setLanguage("ja");
    vi.mocked(invoke).mockRejectedValueOnce(new Error("none"));
    await initLanguage();
    expect(getLanguage()).toBe("ja");
  });
  it("OS の失敗の理由を訳すこと (os error の番号は残す)", () => {
    expect(translateError("/a/b: File exists")).toBe("/a/b: すでにあります");
    expect(translateError("/a: b/c: Permission denied (os error 13)")).toBe(
      "/a: b/c: 権限がありません (os error 13)",
    );
    expect(translateError("/a: Something else")).toBe("/a: Something else");
    expect(translateError("No such file or directory (os error 2)")).toBe(
      "ファイルかディレクトリがありません (os error 2)",
    );
    // 値を含む文の中の理由も、訳す
    expect(
      translateMessage(
        "The content search thread terminated abnormally: Permission denied (os error 13)",
      ),
    ).toBe("内容の検索のスレッドが異常終了: 権限がありません (os error 13)");
    expect(translateMessage("/x: File exists")).toBe("/x: すでにあります");
    setLanguage("en");
    expect(translateError("/a: File exists")).toBe("/a: File exists");
  });
});
