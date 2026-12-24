import {
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import Minibuffer from "../../../components/Minibuffer";
import type { DialogState } from "../types";
import { t } from "../../../i18n";

/**
 * OperationDialog コンポーネントのプロパティ.
 */
interface OperationDialogProps {
  /** 表示するダイアログの状態. */
  dialog: DialogState;
  /** ダイアログを閉じるハンドラー. */
  onClose: () => void;
}

/**
 * 左右の矢印キーで, ミニバッファの中のボタンへフォーカスを動かします (端は, 反対側へつなぐ).
 *
 * @param e - キー入力.
 * @returns 動かしたら `true`.
 */
function moveButtonFocus(e: KeyboardEvent<HTMLDivElement>): boolean {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") {
    return false;
  }
  const buttons = [...e.currentTarget.querySelectorAll("button")];
  if (buttons.length === 0) {
    return false;
  }
  const current = buttons.findIndex((b) => b === document.activeElement);
  const step = e.key === "ArrowRight" ? 1 : -1;
  const next = (Math.max(current, 0) + step + buttons.length) % buttons.length;
  buttons[next].focus();
  e.preventDefault();
  return true;
}

/**
 * 入力用のミニバッファ. 名前の入力を求めます.
 *
 * @param props - コンポーネントのプロパティ (入力のダイアログと, 閉じるハンドラー).
 * @returns 入力用のミニバッファのReact要素.
 */
function PromptBody({
  dialog,
  onClose,
}: {
  dialog: Extract<DialogState, { kind: "prompt" }>;
  onClose: () => void;
}): ReactElement {
  const [value, setValue] = useState(dialog.initialValue);
  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    dialog.onSubmit(value);
  };
  return (
    <form onSubmit={handleSubmit} style={{ display: "flex", gap: "0.5rem" }}>
      <input
        type="text"
        aria-label={t("Name")}
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.target.select()}
        // Tab はフォーカスを動かさない (動かすと, ボタンを経て, パス入力欄へ移ってしまう).
        onKeyDown={(e) => {
          if (e.key === "Tab") {
            e.preventDefault();
          }
        }}
        style={{ flex: 1, padding: "0.25rem 0.4rem" }}
      />
      <button type="submit">OK</button>
      <button type="button" onClick={onClose}>
        {t("Cancel")}
      </button>
    </form>
  );
}

/**
 * 確認用のミニバッファ. `y` で承諾, `n` で取り消します. `←` `→` で「はい」「いいえ」のボタンを行き来し, `Enter` で押します.
 *
 * @param props - コンポーネントのプロパティ (確認のダイアログと, 閉じるハンドラー).
 * @returns 確認用のミニバッファのReact要素.
 */
function ConfirmBody({
  dialog,
  onClose,
}: {
  dialog: Extract<DialogState, { kind: "confirm" }>;
  onClose: () => void;
}): ReactElement {
  return (
    <div
      onKeyDown={(e) => {
        if (moveButtonFocus(e)) {
          return;
        }
        // 使ったキーは, 閉じた後の一覧のキー操作 (`n` は次の行など) に届かないようにする
        if (e.key === "y") {
          e.preventDefault();
          e.stopPropagation();
          dialog.onConfirm();
        } else if (e.key === "n") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <p style={{ margin: "0 0 0.75rem 0" }}>{dialog.message}</p>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <button type="button" autoFocus onClick={dialog.onConfirm}>
          {t("Yes")}
        </button>
        <button type="button" onClick={onClose}>
          {t("No")}
        </button>
      </div>
    </div>
  );
}

/**
 * 選択肢用のミニバッファ. 各選択肢のキー (例: `y` / `n` / `a`) で選び, `Esc` で取りやめます. `←` `→` で選択肢のボタンを行き来し, `Enter` で押します.
 *
 * @param props - コンポーネントのプロパティ (選択肢のダイアログ).
 * @returns 選択肢用のミニバッファのReact要素.
 */
function ChoiceBody({
  dialog,
}: {
  dialog: Extract<DialogState, { kind: "choice" }>;
}): ReactElement {
  return (
    <div
      onKeyDown={(e) => {
        if (moveButtonFocus(e)) {
          return;
        }
        const choice = dialog.choices.find((c) => c.key === e.key);
        if (choice) {
          // `m` が一覧のマークにならないように, 一覧のキー操作へは渡さない
          e.preventDefault();
          e.stopPropagation();
          choice.run();
        }
      }}
    >
      <p style={{ margin: "0 0 0.75rem 0", whiteSpace: "pre-line" }}>
        {dialog.message}
      </p>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        {dialog.choices.map((choice, index) => (
          <button
            key={choice.key}
            type="button"
            autoFocus={index === 0}
            onClick={choice.run}
          >
            {choice.label} ({choice.key})
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * 操作の途中で表示する入力・確認・選択のミニバッファ.
 *
 * @param props - コンポーネントのプロパティ.
 * @returns ミニバッファのReact要素.
 */
export default function OperationDialog({
  dialog,
  onClose,
}: OperationDialogProps): ReactElement {
  return (
    <Minibuffer title={dialog.title} onClose={onClose}>
      {dialog.kind === "prompt" && (
        <PromptBody dialog={dialog} onClose={onClose} />
      )}
      {dialog.kind === "confirm" && (
        <ConfirmBody dialog={dialog} onClose={onClose} />
      )}
      {dialog.kind === "choice" && <ChoiceBody dialog={dialog} />}
    </Minibuffer>
  );
}
