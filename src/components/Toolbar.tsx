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

/**
 * ツールバー (コピー・切り取り・貼り付け). アクティブなペインが対象です.
 *
 * @param props - `disabled` は, キー操作を受け付けない間. `onCommand` は, ボタンのコマンドを実行する.
 * @returns ツールバーのReact要素.
 */
export default function Toolbar({
  disabled,
  onCommand,
}: {
  disabled: boolean;
  onCommand: (command: Command) => void;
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
    </div>
  );
}
