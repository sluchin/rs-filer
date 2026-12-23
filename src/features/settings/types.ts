import type {
  AppConfig_Serialize,
  ColumnWidths_Serialize,
  FontSize,
  LastPaths,
  PaneColumnWidths_Serialize,
  PaneHistory_Serialize,
  Theme,
} from "../../bindings";

/** アプリケーションの設定 (バックエンドから受け取る形. そのまま `save_config` にも渡せる). */
export type AppConfig = AppConfig_Serialize;

/** ファイル一覧の列幅設定. */
export type ColumnWidths = ColumnWidths_Serialize;

/** ペイン毎の列幅設定. */
export type PaneColumnWidths = PaneColumnWidths_Serialize;

/** ディレクトリの移動履歴 (ペイン毎). */
export type PaneHistory = PaneHistory_Serialize;

export type { FontSize, LastPaths, Theme };

/** 名前の列の幅を保存していないときに, キー操作で幅を変える起点にする幅 (px). */
export const DEFAULT_NAME_COLUMN_WIDTH = 300;

/** ディレクトリの移動履歴の, ペインごとの件数の上限の既定値 (バックエンドの `DEFAULT_HISTORY_LIMIT` に合わせる). */
export const DEFAULT_HISTORY_LIMIT = 1000;

/** 最近開いたファイルの件数の上限の既定値 (バックエンドの `DEFAULT_RECENT_FILES_LIMIT` に合わせる). */
export const DEFAULT_RECENT_FILES_LIMIT = 300;

/**
 * ペインが今のディレクトリで使う列幅を返す. ディレクトリごとの設定があればそれ, なければペイン毎の設定.
 *
 * @param config - アプリケーションの設定.
 * @param paneId - ペイン.
 * @param path - ペインが開いているディレクトリ.
 * @returns 使う列幅.
 */
export function columnWidthsFor(
  config: Pick<AppConfig, "pane_column_widths" | "dir_column_widths">,
  paneId: "left" | "right",
  path: string,
): ColumnWidths {
  return config.dir_column_widths?.[path] ?? config.pane_column_widths[paneId];
}

/** 既定の設定 (バックエンドの `AppConfig::default()` に合わせる). */
export const DEFAULT_CONFIG: AppConfig = {
  theme: "classic",
  font_size: "medium",
  editor: null,
  terminal: null,
  pane_column_widths: { left: {}, right: {} },
  history_limit: DEFAULT_HISTORY_LIMIT,
  recent_files_limit: DEFAULT_RECENT_FILES_LIMIT,
  // 読み込むまでは問い合わせない (設定で切っている場合があるため)
  check_for_updates: false,
};

/** `M-t` でテーマを切り替えるときの順番. */
export const THEME_CYCLE: Theme[] = ["classic", "dark"];

/** `M-0` でフォントサイズを切り替えるときの順番. */
export const FONT_SIZE_CYCLE: FontSize[] = ["small", "medium", "large"];
