import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";
import { setLanguage } from "../src/i18n";

// メニューの「〜について」の通知 (Tauri のイベント) と, アプリの情報は, テストでは使わない.
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ listen: vi.fn(async () => () => {}) }),
}));
vi.mock("@tauri-apps/api/app", () => ({
  getName: vi.fn(async () => "rsfiler"),
  getVersion: vi.fn(async () => "0.0.0"),
}));

// 試験の文字列は、日本語で確かめる (多言語化の試験は、tests/i18n.test.ts)
setLanguage("ja");
