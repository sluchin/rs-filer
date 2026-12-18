import type { ReactElement } from "react";
import { formatBytesDetail, formatDate } from "../../../utils/formatters";
import type { InfoState, ItemInfo, ItemKind, StatsState } from "../types";
import { t } from "../../../i18n";

/**
 * InfoPane コンポーネントのプロパティ.
 */
interface InfoPaneProps {
  /** 詳細の取得状況. */
  info: InfoState;
  /** ディレクトリの配下の合計の計算状況. ディレクトリ以外では `idle`. */
  stats: StatsState;
}

/** 種類の表示名. */
const KIND_LABELS: Record<ItemKind, string> = {
  file: "File",
  dir: "Directory",
  symlink: "Symbolic link",
  other: "Other",
};

/**
 * 詳細の 1 行 (見出しと値).
 */
export interface InfoRow {
  /** 見出し. */
  label: string;
  /** 値. */
  value: string;
}

/**
 * 配下の合計を, 表示する文字列にします.
 *
 * @param stats - 配下の合計の計算状況.
 * @returns 表示する文字列. 対象外 (`idle`) の場合は null.
 */
function statsText(stats: StatsState): string | null {
  if (stats.status === "idle") {
    return null;
  }
  if (stats.status === "loading") {
    return t("Calculating...");
  }
  if (stats.status === "error") {
    return stats.message;
  }
  const { files, dirs, bytes, errors, complete } = stats.stats;
  const notes = [
    complete ? null : t("Partial (time or count limit)"),
    errors > 0 ? t("{n} unreadable items", { n: String(errors) }) : null,
  ].filter(Boolean);
  const suffix = notes.length > 0 ? ` (${notes.join(", ")})` : "";
  return t("Files {files} / Directories {dirs} / {size}{suffix}", {
    files: files.toLocaleString("en-US"),
    dirs: dirs.toLocaleString("en-US"),
    size: formatBytesDetail(bytes),
    suffix,
  });
}

/**
 * 項目の詳細を, 表示する行にします. 値が無い項目 (作成日時が不明など) は, 行にしません.
 *
 * @param info - 項目の詳細.
 * @param stats - ディレクトリの配下の合計の計算状況.
 * @returns 表示する行 (上から順).
 */
export function infoRows(info: ItemInfo, stats: StatsState): InfoRow[] {
  const isDir = info.kind === "dir";
  const attributes = [
    info.readonly ? t("Read-only") : null,
    info.hidden ? t("Hidden") : null,
  ].filter(Boolean);
  const candidates: (InfoRow | null)[] = [
    { label: t("Name"), value: info.name },
    { label: t("Location"), value: info.path },
    { label: t("Type"), value: t(KIND_LABELS[info.kind]) },
    info.symlink_target !== null
      ? { label: t("Link target"), value: info.symlink_target }
      : null,
    info.extension !== null
      ? { label: t("Extension"), value: info.extension }
      : null,
    isDir ? null : { label: t("Size"), value: formatBytesDetail(info.size) },
    info.modified !== null
      ? { label: t("Modified"), value: formatDate(info.modified) }
      : null,
    info.created !== null
      ? { label: t("Created"), value: formatDate(info.created) }
      : null,
    info.accessed !== null
      ? { label: t("Accessed"), value: formatDate(info.accessed) }
      : null,
    {
      label: t("Attributes"),
      value: attributes.length > 0 ? attributes.join(", ") : t("None"),
    },
    info.permissions !== null
      ? { label: t("Permissions"), value: info.permissions }
      : null,
    isDir && info.child_files !== null && info.child_dirs !== null
      ? {
          label: t("Direct children"),
          value: t("Files {files} / Directories {dirs}", {
            files: info.child_files.toLocaleString("en-US"),
            dirs: info.child_dirs.toLocaleString("en-US"),
          }),
        }
      : null,
    isDir && statsText(stats) !== null
      ? { label: t("Total below"), value: statsText(stats) as string }
      : null,
  ];
  return candidates.filter((row): row is InfoRow => row !== null);
}

/**
 * 項目の詳細を表示するペイン. 反対側のペインの場所に表示されます (プレビューと同じ場所).
 *
 * @param props - コンポーネントのプロパティ.
 * @returns 詳細のReact要素.
 */
export default function InfoPane({ info, stats }: InfoPaneProps): ReactElement {
  const name = info.status === "ready" ? info.info.name : "";
  return (
    <div role="region" aria-label="info pane" className="pane preview-pane">
      <div className="preview-header">
        <span>{name}</span>
        <span>{t("Details")}</span>
      </div>
      <div className="preview-body">
        {info.status === "idle" && (
          <p className="preview-message">
            {t("There is nothing to show details for.")}
          </p>
        )}
        {info.status === "loading" && (
          <p className="preview-message">{t("Loading...")}</p>
        )}
        {info.status === "error" && (
          <p className="preview-message">{info.message}</p>
        )}
        {info.status === "ready" && (
          <dl className="info-list">
            {infoRows(info.info, stats).map((row) => (
              <div key={row.label} className="info-row">
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}
