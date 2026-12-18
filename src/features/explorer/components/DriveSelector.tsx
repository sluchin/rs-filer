import type { ReactElement } from "react";
import Minibuffer from "../../../components/Minibuffer";
import { t } from "../../../i18n";

/**
 * DriveSelector コンポーネントのプロパティ.
 */
interface DriveSelectorProps {
  /** 選べるドライブのルートパス. */
  drives: string[];
  /** ドライブを選んだときのハンドラー. */
  onSelect: (root: string) => void;
  /** 閉じるハンドラー. */
  onClose: () => void;
}

/**
 * ドライブ切り替え用のミニバッファ.
 *
 * @param props - コンポーネントのプロパティ.
 * @returns ミニバッファのReact要素.
 */
export default function DriveSelector({
  drives,
  onSelect,
  onClose,
}: DriveSelectorProps): ReactElement {
  return (
    <Minibuffer title={t("Select a drive")} onClose={onClose}>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        {drives.map((root, index) => (
          <button
            key={root}
            type="button"
            autoFocus={index === 0}
            onClick={() => onSelect(root)}
          >
            {root}
          </button>
        ))}
      </div>
    </Minibuffer>
  );
}
