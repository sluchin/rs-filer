import { t } from "../../i18n";

/**
import { t } from "../../i18n";
 * 名前の一覧を, 先頭の 3 件までにして, 続きがあれば「ほか」を付けます.
 *
 * @param names - 名前の一覧.
 * @returns 表示用の文字列 (例: `a, b, c ほか`).
 */
function listNames(names: string[]): string {
  const more = names.length > 3 ? t(" and more") : "";
  return `${names.slice(0, 3).join(", ")}${more}`;
}

/**
 * 同名のものがあるときの, 上書きの確認の文を作ります.
 *
 * 配置先のほうが更新日時が新しいもの (古いもので上書きすることになるもの) があれば警告を添えます.
 *
 * @param label - 表示に使う動詞 (コピー・移動).
 * @param conflicts - 同名のものがある対象の名前.
 * @param stale - そのうち, 配置先のほうが更新日時が新しいものの名前.
 * @returns 確認の文.
 */
export function overwriteMessage(
  label: string,
  conflicts: string[],
  stale: string[],
): string {
  const warning =
    stale.length > 0
      ? t(
          " Warning: {n} items ({names}) are newer at the destination, so they would be overwritten by older ones.",
          { n: String(stale.length), names: listNames(stale) },
        )
      : "";
  return t(
    "{n} items already exist ({names}).{warning} Overwrite and {verb}? (y/n)",
    {
      n: String(conflicts.length),
      names: listNames(conflicts),
      warning,
      verb: label,
    },
  );
}

/**
 * 同名のディレクトリを統合するときの, ファイル 1 件ごとの上書きの確認の文を作ります.
 *
 * @param name - 確認で表示する名前.
 * @param position - 何件目か (1 から).
 * @param total - 全部で何件か.
 * @param stale - 配置先のほうが更新日時が新しいか.
 * @returns 確認の文.
 */
export function nestedMessage(
  name: string,
  position: number,
  total: number,
  stale: boolean,
): string {
  const warning = stale
    ? t(
        " Warning: it is newer at the destination, so it would be overwritten by an older one.",
      )
    : "";
  return t(
    '"{name}" already exists ({position}/{total}).{warning} Overwrite?',
    {
      name,
      position: String(position),
      total: String(total),
      warning,
    },
  );
}
