import type { ReactElement } from "react";
import Modal from "../../../components/Modal";
import type { TaskState, TransferKind } from "../types";
import { t } from "../../../i18n";

/** 操作の種類ごとの, 見出し. */
const TITLES: Record<TransferKind, string> = {
  copy: "Copying",
  move: "Moving",
  delete: "Deleting",
};

/**
 * TaskProgressModal コンポーネントのプロパティ.
 */
interface TaskProgressModalProps {
  /** 実行中の操作の状態. */
  task: TaskState;
  /** 中断のハンドラー. */
  onCancel: () => void;
  /** バックグラウンドへ回すハンドラー. */
  onBackground: () => void;
}

/**
 * コピー・移動・削除の進捗を示すダイアログ. `C-g` または `Esc` か「中断」ボタンで中断します.
 * 枠外のクリックでは中断しません. 「バックグラウンド」ボタンで, ダイアログを隠して処理を続けます.
 *
 * @param props - コンポーネントのプロパティ.
 * @returns ダイアログのReact要素.
 */
export default function TaskProgressModal({
  task,
  onCancel,
  onBackground,
}: TaskProgressModalProps): ReactElement {
  return (
    <Modal
      title={t(TITLES[task.kind])}
      onClose={onCancel}
      closeOnBackdrop={false}
    >
      <div
        onKeyDown={(e) => {
          if (e.ctrlKey && e.key === "g") {
            e.preventDefault();
            onCancel();
          }
        }}
      >
        <p className="task-current">{task.current || t("Preparing...")}</p>
        <progress
          aria-label={t("Progress")}
          className="task-progress"
          value={task.done}
          max={Math.max(task.total, 1)}
        />
        <div style={{ marginTop: "0.75rem" }}>
          <button
            type="button"
            autoFocus
            disabled={task.cancelling}
            onClick={onCancel}
          >
            {task.cancelling ? t("Cancelling...") : t("Cancel (C-g)")}
          </button>{" "}
          <button type="button" onClick={onBackground}>
            {t("Background")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
