import type { ReactElement } from "react";
import Modal from "../../../components/Modal";
import { COMMAND_DESCRIPTIONS } from "../commandNames";
import { reverseKeymap, type Keymap } from "../keymap";
import type { Command } from "../types";
import { t } from "../../../i18n";

/**
 * HelpDialog コンポーネントのプロパティ.
 */
interface HelpDialogProps {
  /** 表示するキーマップ (ユーザー設定を反映済みのもの). */
  keymap: Keymap;
  /** 閉じるハンドラー. */
  onClose: () => void;
}

/** コマンド名の別名 (キーマップには現れないため, 固定で案内する). */
const ALIASES: [string, Command][] = [
  ["refresh", "reload"],
  ["find", "filter"],
  ["up", "parent"],
  ["exit", "quit"],
];

/**
 * コマンド一覧のダイアログ (`:help` / `?`). 割り当てられているキーと説明を表示します.
 *
 * @param props - コンポーネントのプロパティ.
 * @returns ダイアログのReact要素.
 */
export default function HelpDialog({
  keymap,
  onClose,
}: HelpDialogProps): ReactElement {
  const keysByCommand = reverseKeymap(keymap);
  const commands = Object.keys(COMMAND_DESCRIPTIONS) as Command[];

  return (
    <Modal title={t("Commands")} onClose={onClose}>
      <div className="help-table-scroll">
        <table className="help-table">
          <thead>
            <tr>
              <th>{t("Key")}</th>
              <th>{t("Command")}</th>
              <th>{t("Description")}</th>
            </tr>
          </thead>
          <tbody>
            {commands.map((command) => (
              <tr key={command}>
                <td>{(keysByCommand[command] ?? []).join(" / ")}</td>
                <td>{command}</td>
                <td>{t(COMMAND_DESCRIPTIONS[command])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="help-aliases">
        {t("Aliases (enter in the command palette):")}{" "}
        {ALIASES.map(([alias, command]) => `${alias}→${command}`).join(", ")}
      </p>
      <button type="button" autoFocus onClick={onClose}>
        {t("Close")}
      </button>
    </Modal>
  );
}
