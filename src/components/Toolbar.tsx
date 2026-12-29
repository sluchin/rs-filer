import type { ReactElement } from "react";
import type { Command } from "../features/keybindings/types";
import { t } from "../i18n";

/** コピー, 切り取り, 貼り付け (コマンド, 名前, 16x16 のアイコンの線). ツールバーとメニューに出す. */
export const CLIPBOARD_COMMANDS: {
  command: Command;
  label: string;
  icon: string;
}[] = [
  {
    command: "copyToClipboard",
    label: "Copy",
    icon: "M5.5 5.5h8v9h-8z M3 11V1.5h7.5V3",
  },
  {
    command: "cutToClipboard",
    label: "Cut",
    icon: "M5 2l5 8 M11 2L6 10 M4.5 10a2 2 0 1 0 .1 0z M11.5 10a2 2 0 1 0 .1 0z",
  },
  {
    command: "pasteFromClipboard",
    label: "Paste",
    icon: "M5.5 2.5h-3v12h11v-12h-3 M5.5 1.5h5v3h-5z",
  },
];

/** 更新の確認の, 16x16 のアイコンの線 (下向きの矢印を円で囲う). */
const CHECK_FOR_UPDATES_ICON =
  "M8 1a7 7 0 1 0 6.93 8 M8 1v6 M8 1l-2.5 2.5 M8 1l2.5 2.5";

/**
 * ツールバー (コピー・切り取り・貼り付け・更新の確認). アクティブなペインが対象です.
 *
 * @param props - `disabled` は, キー操作を受け付けない間. `onCommand` は, ボタンのコマンドを実行する.
 * `onCheckForUpdates` は, 更新の確認のボタンを押したとき.
 * @returns ツールバーのReact要素.
 */
export default function Toolbar({
  disabled,
  onCommand,
  onCheckForUpdates,
}: {
  disabled: boolean;
  onCommand: (command: Command) => void;
  onCheckForUpdates: () => void;
}): ReactElement {
  return (
    <div className="toolbar" role="toolbar" aria-label={t("Toolbar")}>
      {CLIPBOARD_COMMANDS.map(({ command, label, icon }) => (
        <button
          key={command}
          type="button"
          // 文字は出さず, 名前はツールチップと読み上げに使う
          title={t(label)}
          aria-label={t(label)}
          disabled={disabled}
          // 一覧のキー操作を続けられるように, フォーカスを移さない
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onCommand(command)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d={icon} />
          </svg>
        </button>
      ))}
      <button
        type="button"
        title={t("Check for updates")}
        aria-label={t("Check for updates")}
        // キー操作が無効 (ダイアログの表示中など) でも, 更新の確認はいつでもできる
        onMouseDown={(e) => e.preventDefault()}
        onClick={onCheckForUpdates}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d={CHECK_FOR_UPDATES_ICON} />
        </svg>
      </button>
    </div>
  );
}
