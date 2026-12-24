import { describe, it, expect } from "vitest";
import type { FileEntry } from "@/features/explorer/types";
import {
  compareNames,
  compilePattern,
  deriveFiles,
  extensionOf,
  DEFAULT_COLUMN_ORDER,
  nextSort,
  normalizeColumnOrder,
  sortCycle,
  reverseSort,
  SORT_CYCLE,
  sortByColumn,
  sortLabel,
} from "@/features/explorer/view";
import { kindLabel } from "@/utils/fileKind";

const entry = (name: string, over: Partial<FileEntry> = {}): FileEntry => ({
  name,
  path: `/d/${name}`,
  is_dir: false,
  size: 0,
  modified: null,
  readonly: false,
  hidden: false,
  ...over,
});

const names = (files: FileEntry[]): string[] => files.map((f) => f.name);
const view = {
  showHidden: true,
  sort: { key: "name" as const, desc: false },
  filter: null,
};

describe("extensionOf", () => {
  it.each([
    ["a.TXT", "txt"],
    ["a.tar.gz", "gz"],
    [".bashrc", ""],
    ["Makefile", ""],
  ])("正常系: %s の拡張子は %j であること", (name, expected) => {
    expect(extensionOf(name)).toBe(expected);
  });
});

describe("deriveFiles", () => {
  const all = [
    entry("b.txt", { size: 30, modified: 300 }),
    entry("A.md", { size: 10, modified: 100 }),
    entry("c.js", { size: 20 }),
    entry("dirB", { is_dir: true }),
    entry("dirA", { is_dir: true }),
    entry(".hidden", { hidden: true }),
    entry("file10.txt", { size: 5, modified: 200 }),
    entry("file2.txt", { size: 5, modified: 200 }),
  ];

  it("正常系: 名前順ではディレクトリが先頭に並び, 大文字小文字と数字の並びが考慮されること", () => {
    expect(names(deriveFiles(all, view))).toEqual([
      "dirA",
      "dirB",
      ".hidden",
      "A.md",
      "b.txt",
      "c.js",
      "file2.txt",
      "file10.txt",
    ]);
  });

  it("正常系: 降順でもディレクトリは先頭で, 中身が逆順になること", () => {
    const result = names(
      deriveFiles(all, { ...view, sort: { key: "name", desc: true } }),
    );
    expect(result.slice(0, 2)).toEqual(["dirB", "dirA"]);
    expect(result[2]).toBe("file10.txt");
  });

  it("正常系: 拡張子・サイズ・更新日時でソートできること", () => {
    const by = (key: "ext" | "size" | "date", desc = false): string[] =>
      names(deriveFiles(all, { ...view, sort: { key, desc } })).slice(2);
    expect(by("ext")[0]).toBe(".hidden");
    expect(by("ext")[1]).toBe("c.js");
    expect(by("size")[0]).toBe(".hidden");
    expect(by("size").slice(-1)).toEqual(["b.txt"]);
    expect(by("date").slice(-1)).toEqual(["b.txt"]);
    expect(by("size", true)[0]).toBe("b.txt");
  });

  it("正常系: 更新日時の順では, ディレクトリ同士も更新日時で並ぶこと (同じなら名前順)", () => {
    const dirs = [
      entry("dirA", { is_dir: true, modified: 300 }),
      entry("dirB", { is_dir: true, modified: 100 }),
      entry("dirC", { is_dir: true, modified: 200 }),
      entry("dirD", { is_dir: true, modified: 200 }),
      entry("f.txt", { modified: 50 }),
    ];
    const by = (desc: boolean): string[] =>
      names(deriveFiles(dirs, { ...view, sort: { key: "date", desc } }));
    expect(by(false)).toEqual(["dirB", "dirC", "dirD", "dirA", "f.txt"]);
    expect(by(true).slice(0, 4)).toEqual(["dirA", "dirD", "dirC", "dirB"]);
  });

  it("正常系: サイズや日時が無いエントリも並べ替えできること", () => {
    const missing = [
      { ...entry("x"), size: undefined as never },
      { ...entry("y"), size: undefined as never },
    ];
    expect(
      names(
        deriveFiles(missing, { ...view, sort: { key: "size", desc: false } }),
      ),
    ).toEqual(["x", "y"]);
    expect(
      names(deriveFiles(all, { ...view, sort: { key: "date", desc: false } })),
    ).toContain("c.js");
  });

  it("正常系: 隠しファイルを除外できること", () => {
    expect(
      names(deriveFiles(all, { ...view, showHidden: false })),
    ).not.toContain(".hidden");
  });

  it("正常系: 名前の絞り込みは大文字小文字を区別しない部分一致であること", () => {
    expect(names(deriveFiles(all, { ...view, filter: "TXT" }))).toEqual([
      "b.txt",
      "file2.txt",
      "file10.txt",
    ]);
  });

  it("正常系: 同一拡張子のファイルは名前の自然順でタイブレークされること", () => {
    const sameExt = [entry("z.txt"), entry("a10.txt"), entry("a2.txt")];
    expect(
      names(
        deriveFiles(sameExt, { ...view, sort: { key: "ext", desc: false } }),
      ),
    ).toEqual(["a2.txt", "a10.txt", "z.txt"]);
  });
});

describe("compilePattern", () => {
  it("正常系: ワイルドカードは大文字小文字を区別せず, 全体に一致すること", () => {
    const match = compilePattern("*.TXT");
    expect(match("a.txt")).toBe(true);
    expect(match("a.txt.bak")).toBe(false);
    expect(compilePattern("f?le")(" file")).toBe(false);
    expect(compilePattern("f?le")("file")).toBe(true);
  });

  it("正常系: 正規表現の特殊文字はワイルドカードではそのまま扱われること", () => {
    expect(compilePattern("a+b(1).c")("a+b(1).c")).toBe(true);
    expect(compilePattern("a+b(1).c")("aab(1)xc")).toBe(false);
  });

  it("正常系: /で囲むと正規表現になること", () => {
    const match = compilePattern("/^a\\d+$/");
    expect(match("a12")).toBe(true);
    expect(match("b12")).toBe(false);
  });

  it("異常系: 不正な正規表現は例外になること", () => {
    expect(() => compilePattern("/(/")).toThrow();
  });

  it("境界: / だけや //  は正規表現ではなくワイルドカードとして扱われること", () => {
    expect(compilePattern("/")("/")).toBe(true);
    expect(compilePattern("//")("//")).toBe(true);
  });
});

describe("nextSort / sortLabel", () => {
  it("正常系: 次のソートへ進み, 最後は最初に戻ること", () => {
    expect(nextSort(SORT_CYCLE[0])).toEqual(SORT_CYCLE[1]);
    expect(nextSort(SORT_CYCLE[SORT_CYCLE.length - 1])).toEqual(SORT_CYCLE[0]);
  });

  it("正常系: 名前 ↓ の次は, 次の列の種類 ↑ になること", () => {
    expect(nextSort({ key: "name", desc: true })).toEqual({
      key: "kind",
      desc: false,
    });
  });

  it("正常系: 列の順序を変えると, その順に切り替わること (拡張子は最後)", () => {
    const order = normalizeColumnOrder(["col_date", "col_attr", "col_name"]);
    expect(sortCycle(order).map((s) => s.key)).toEqual(
      ["date", "name", "kind", "size", "ext"].flatMap((key) => [key, key]),
    );
    expect(nextSort({ key: "date", desc: true }, order)).toEqual({
      key: "name",
      desc: false,
    });
  });

  it("正常系: 保存した列の順序は, 知らない名前と重複を捨て, 無い列を後ろに足すこと", () => {
    expect(normalizeColumnOrder()).toEqual(DEFAULT_COLUMN_ORDER);
    expect(normalizeColumnOrder(["col_size", "x", "col_size"])).toEqual([
      "col_size",
      "col_name",
      "col_kind",
      "col_date",
      "col_attr",
    ]);
  });

  it("正常系: reverseSort は, 基準を変えずに向きだけを逆にすること", () => {
    expect(reverseSort({ key: "size", desc: false })).toEqual({
      key: "size",
      desc: true,
    });
    expect(reverseSort({ key: "date", desc: true })).toEqual({
      key: "date",
      desc: false,
    });
  });

  it("正常系: 表示用の文字列になること", () => {
    expect(sortLabel({ key: "name", desc: false })).toBe("名前 ↑");
    expect(sortLabel({ key: "date", desc: true })).toBe("更新日時 ↓");
    expect(sortLabel({ key: "ext", desc: false })).toBe("拡張子 ↑");
    expect(sortLabel({ key: "size", desc: false })).toBe("サイズ ↑");
  });
});

describe("列の見出しと種類の順", () => {
  const entry = (name: string, is_dir = false): FileEntry => ({
    name,
    path: `/d/${name}`,
    is_dir,
    size: 0,
    modified: 0,
    readonly: false,
    hidden: false,
  });

  it("正常系: 同じ基準の列なら向きを逆にし, ほかの列なら昇順にすること", () => {
    expect(sortByColumn({ key: "size", desc: false }, "size")).toEqual({
      key: "size",
      desc: true,
    });
    expect(sortByColumn({ key: "size", desc: true }, "date")).toEqual({
      key: "date",
      desc: false,
    });
  });

  it("正常系: 種類の順は, 種類の名前で並べ, 同じ種類は名前で並べること. ディレクトリは上のまま", () => {
    const all = [
      entry("b.txt"),
      entry("z.png"),
      entry("sub", true),
      entry("a.txt"),
    ];
    const names = (desc: boolean): string[] =>
      deriveFiles(all, {
        showHidden: false,
        filter: null,
        sort: { key: "kind", desc },
      }).map((f) => f.name);
    const byKind = [...all]
      .filter((f) => !f.is_dir)
      .sort(
        (a, b) =>
          compareNames(kindLabel(a.name, false), kindLabel(b.name, false)) ||
          compareNames(a.name, b.name),
      )
      .map((f) => f.name);

    expect(names(false)).toEqual(["sub", ...byKind]);
    expect(names(true)).toEqual(["sub", ...[...byKind].reverse()]);
  });
});
