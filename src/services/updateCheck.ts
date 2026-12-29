/**
 * 新しいリリースがあるかを, GitHub に問い合わせる.
 *
 * 公開されたリリースだけが対象 (下書きと先行版は含まない). 起動のときと, その後は 1 時間ごとに
 * 問い合わせる. 通信できないときは, 何もしない.
 */

/** このアプリのリポジトリ. */
export const REPOSITORY = "sluchin/rs-filer";
/** 起動している間に問い合わせ直す間隔 (ミリ秒). */
export const CHECK_INTERVAL_MS = 60 * 60 * 1000;

const DISMISSED = "update.dismissed";

/** 新しいリリース. */
export interface Update {
  /** タグ (`v1.2.3`). */
  tag: string;
  /** リリースのページ. */
  url: string;
}

/** 版の番号 (`v1.2.3` か `1.2.3`) を, 数の並びにする. 形が違えば `null`. */
function parse(version: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? match.slice(1).map(Number) : null;
}

/**
 * `candidate` が `current` より新しい版かを返します.
 *
 * @param candidate - 比べる版.
 * @param current - いまの版.
 * @returns 新しければ `true`. どちらかの形が違えば `false`.
 */
export function isNewer(candidate: string, current: string): boolean {
  const a = parse(candidate);
  const b = parse(current);
  if (a === null || b === null) return false;
  const at = a.findIndex((part, index) => part !== b[index]);
  return at >= 0 && a[at] > b[at];
}

/** 最新のリリースのタグ. */
async function latestTag(): Promise<string> {
  const response = await fetch(
    `https://api.github.com/repos/${REPOSITORY}/releases/latest`,
    { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" },
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return String(((await response.json()) as { tag_name?: unknown }).tag_name);
}

/**
 * 知らせるべき, 新しいリリースを調べます.
 *
 * @param current - いまの版.
 * @param force - 閉じた版も知らせるか (「≡」のメニューの「更新を確認」).
 * @returns 新しいリリース. 無いときや (`force` でなければ) 閉じた版のときは `null`.
 */
export async function findUpdate(
  current: string,
  force = false,
): Promise<Update | null> {
  const tag = await latestTag();
  if (
    !isNewer(tag, current) ||
    (!force && localStorage.getItem(DISMISSED) === tag)
  ) {
    return null;
  }
  return { tag, url: `https://github.com/${REPOSITORY}/releases/tag/${tag}` };
}

/**
 * この版の通知を, もう出さないようにします.
 *
 * @param tag - 閉じた版のタグ.
 */
export function dismissUpdate(tag: string): void {
  localStorage.setItem(DISMISSED, tag);
}
