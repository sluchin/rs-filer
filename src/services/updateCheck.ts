/**
 * 新しいリリースがあるかを, GitHub に問い合わせる.
 *
 * 公開されたリリースだけが対象 (下書きと先行版は含まない). 問い合わせは 1 日 1 回までで,
 * 通信できないときは, 何もしない.
 */

/** このアプリのリポジトリ. */
export const REPOSITORY = "sluchin/rs-filer";
/** 問い合わせの間隔 (ミリ秒). */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

const CHECKED_AT = "update.checkedAt";
const LATEST = "update.latest";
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

/** 最新のリリースのタグ. 前の問い合わせから 1 日たっていなければ, 覚えた値を返す. */
async function latestTag(now: number): Promise<string> {
  if (now - Number(localStorage.getItem(CHECKED_AT)) < CHECK_INTERVAL_MS) {
    return localStorage.getItem(LATEST) ?? "";
  }
  const response = await fetch(
    `https://api.github.com/repos/${REPOSITORY}/releases/latest`,
    { headers: { Accept: "application/vnd.github+json" } },
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const tag = String(
    ((await response.json()) as { tag_name?: unknown }).tag_name,
  );
  localStorage.setItem(CHECKED_AT, String(now));
  localStorage.setItem(LATEST, tag);
  return tag;
}

/**
 * 知らせるべき, 新しいリリースを調べます.
 *
 * @param current - いまの版.
 * @param now - いまの時刻 (ミリ秒).
 * @returns 新しいリリース. 無いときや, 閉じた版のときは `null`.
 */
export async function findUpdate(
  current: string,
  now: number = Date.now(),
): Promise<Update | null> {
  const tag = await latestTag(now);
  if (!isNewer(tag, current) || localStorage.getItem(DISMISSED) === tag) {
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
