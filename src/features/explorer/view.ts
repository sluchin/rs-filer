import type { FileEntry, SortKey, SortOption } from "./types";
import { t } from "../../i18n";
import { kindLabel } from "../../utils/fileKind";

/**
 * 表示の絞り込み・並べ替えに使う設定.
 */
export interface ViewOptions {
  /** 隠しファイルを表示するかどうか. */
  showHidden: boolean;
  /** ソートの設定. */
  sort: SortOption;
  /** 名前の絞り込み文字列. 絞り込み中でない場合は null. */
  filter: string | null;
}

/** 一覧の列の名前 (名前・種類・サイズ・更新日時・属性). */
export type ColumnName =
  "col_name" | "col_kind" | "col_size" | "col_date" | "col_attr";

/** 列を左から並べる, 既定の順序. */
export const DEFAULT_COLUMN_ORDER: ColumnName[] = [
  "col_name",
  "col_kind",
  "col_size",
  "col_date",
  "col_attr",
];

/** 並べ替えられる列と, その基準. */
export const COLUMN_SORT_KEY: Partial<Record<ColumnName, SortKey>> = {
  col_name: "name",
  col_kind: "kind",
  col_size: "size",
  col_date: "date",
};

/**
 * 保存した列の順序を, 全ての列が 1 回ずつ並ぶ順序にします. 知らない名前と重複は捨て, 無い列は後ろに足します.
 *
 * @param saved - 保存した順序.
 * @returns 使う順序.
 */
export function normalizeColumnOrder(saved: string[] = []): ColumnName[] {
  const known = saved.filter((name): name is ColumnName =>
    (DEFAULT_COLUMN_ORDER as string[]).includes(name),
  );
  return [...new Set([...known, ...DEFAULT_COLUMN_ORDER])];
}

/**
 * `s` キーで順に切り替えるソートの設定. 列の並びの順 (左から) に, 昇順と降順を並べます.
 * 列の無い拡張子は, 最後です.
 *
 * @param order - 列の順序.
 * @returns ソートの設定の並び.
 */
export function sortCycle(order: ColumnName[]): SortOption[] {
  const keys = order.flatMap((column) => COLUMN_SORT_KEY[column] ?? []);
  return [...keys, "ext" as const].flatMap((key) => [
    { key, desc: false },
    { key, desc: true },
  ]);
}

/** 既定の列の順序のときの, `s` キーで切り替える並び. */
export const SORT_CYCLE: SortOption[] = sortCycle(DEFAULT_COLUMN_ORDER);

/** ソートの基準の表示名. */
const SORT_LABELS: Record<SortKey, string> = {
  name: "Name",
  ext: "Extension",
  size: "Size",
  date: "Modified",
  kind: "Type",
};

/**
 * ソートの設定を, `名前 ↑` のような表示用の文字列にします.
 *
 * @param sort - ソートの設定.
 * @returns 表示用の文字列.
 */
export function sortLabel(sort: SortOption): string {
  return `${t(SORT_LABELS[sort.key])} ${sort.desc ? "↓" : "↑"}`;
}

/**
 * 次のソートの設定を返します. 最後の次は最初に戻ります.
 *
 * @param current - 現在のソートの設定.
 * @param order - 列の順序.
 * @returns 次のソートの設定.
 */
export function nextSort(
  current: SortOption,
  order: ColumnName[] = DEFAULT_COLUMN_ORDER,
): SortOption {
  const cycle = sortCycle(order);
  const index = cycle.findIndex(
    (s) => s.key === current.key && s.desc === current.desc,
  );
  return cycle[(index + 1) % cycle.length];
}

/**
 * 基準はそのままに, 向き (昇順と降順) を逆にしたソートの設定を返します.
 *
 * @param current - 現在のソートの設定.
 * @returns 向きを逆にしたソートの設定.
 */
export function reverseSort(current: SortOption): SortOption {
  return { key: current.key, desc: !current.desc };
}

/**
 * 列の見出しを押したときのソートの設定を返します. 今の基準の列なら向きを逆にし, ほかの列なら昇順にします.
 *
 * @param current - 現在のソートの設定.
 * @param key - 押した列の基準.
 * @returns 新しいソートの設定.
 */
export function sortByColumn(current: SortOption, key: SortKey): SortOption {
  return current.key === key ? reverseSort(current) : { key, desc: false };
}

/**
 * ファイル名の拡張子 (小文字, ドットなし) を返します. 先頭のドットだけの名前 (`.bashrc`) は拡張子なしです.
 *
 * @param name - ファイル名.
 * @returns 拡張子. 無い場合は空文字.
 */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/**
 * 自然順 (数値対応) かつ大文字小文字を区別しない名前比較用の Collator インスタンス.
 * localeCompare は呼び出し毎に Collator を生成して高コストになるため, モジュールレベルでキャッシュして再利用する.
 */
const nameCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

/**
 * 名前を, 大文字小文字を区別せず, 数字の並びを数値として比較します.
 *
 * @param a - 比べる名前.
 * @param b - 比べる名前.
 * @returns `a` が前なら負, 後なら正, 同じなら 0.
 */
export function compareNames(a: string, b: string): number {
  return nameCollator.compare(a, b);
}

/**
 * シュワルツ変換用のソートキー事前計算済みエントリ.
 */
interface DecoratedEntry {
  /** 元のエントリ. */
  entry: FileEntry;
  /** 拡張子 (拡張子の順で並べるときに使う). */
  ext: string;
  /** サイズ (バイト). */
  size: number;
  /** 更新日時 (日時の順で並べるときに使う). */
  date: number;
  /** 種類の名前 (種類の順で並べるときに使う). */
  kind: string;
}

/**
 * 2 つのエントリを比較します. ディレクトリは常にファイルより上に並びます (昇順・降順に関わらず).
 * ディレクトリ同士は, 更新日時の順のときは更新日時で, それ以外の基準では名前で比較します.
 *
 * @param a - 比べるエントリ.
 * @param b - 比べるエントリ.
 * @param sort - 並べ替えの基準と向き.
 * @returns `a` が前なら負, 後なら正, 同じなら 0.
 */
function compareDecorated(
  a: DecoratedEntry,
  b: DecoratedEntry,
  sort: SortOption,
): number {
  if (a.entry.is_dir !== b.entry.is_dir) {
    return a.entry.is_dir ? -1 : 1;
  }
  let result = 0;
  if (sort.key === "date") {
    result = a.date - b.date;
  } else if (!a.entry.is_dir) {
    if (sort.key === "ext") {
      result = nameCollator.compare(a.ext, b.ext);
    } else if (sort.key === "size") {
      result = a.size - b.size;
    } else if (sort.key === "kind") {
      result = nameCollator.compare(a.kind, b.kind);
    }
  }
  if (result === 0) {
    result = compareNames(a.entry.name, b.entry.name);
  }
  return sort.desc ? -result : result;
}

/**
 * 全エントリから, 表示するエントリの一覧を作ります.
 *
 * 隠しファイルの除外, 名前の絞り込み (大文字小文字を区別しない部分一致), ソートを適用します.
 * シュワルツ変換により各エントリの比較キー (拡張子・サイズ・更新日時) を事前計算し,
 * キャッシュした Intl.Collator を用いて高速にソートします.
 *
 * @param all - ディレクトリ内のすべてのエントリ.
 * @param view - 表示の設定.
 * @returns 表示するエントリの一覧.
 */
export function deriveFiles(all: FileEntry[], view: ViewOptions): FileEntry[] {
  const needle = (view.filter ?? "").toLowerCase();
  const isExt = view.sort.key === "ext";
  const isKind = view.sort.key === "kind";

  const decorated: DecoratedEntry[] = [];
  for (const f of all) {
    if (
      (view.showHidden || !f.hidden) &&
      f.name.toLowerCase().includes(needle)
    ) {
      decorated.push({
        entry: f,
        ext: isExt && !f.is_dir ? extensionOf(f.name) : "",
        size: f.size ?? 0,
        date: f.modified ?? 0,
        kind: isKind && !f.is_dir ? kindLabel(f.name, false) : "",
      });
    }
  }

  decorated.sort((a, b) => compareDecorated(a, b, view.sort));

  return decorated.map((d) => d.entry);
}

/**
 * ワイルドカード (`*` と `?`) または `/正規表現/` のパターンを, 名前の判定関数にします.
 *
 * @param pattern - パターン. `/` で囲むと正規表現, それ以外はワイルドカード (大文字小文字を区別しない).
 * @returns 名前がパターンに一致するかを返す関数.
 * @throws 正規表現として不正な場合.
 */
export function compilePattern(pattern: string): (name: string) => boolean {
  if (pattern.length > 2 && pattern.startsWith("/") && pattern.endsWith("/")) {
    // `/.../` で囲まれている場合は, 中身をそのまま正規表現として使う.
    const regex = new RegExp(pattern.slice(1, -1));
    return (name) => regex.test(name);
  }
  // ワイルドカードとして扱う: 正規表現の特殊文字は無効化してから, `*`/`?` だけを有効にする.
  const source = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  const regex = new RegExp(`^${source}$`, "i");
  return (name) => regex.test(name);
}
