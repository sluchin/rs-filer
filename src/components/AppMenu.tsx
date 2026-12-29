import { useRef, useState, type ReactElement } from "react";
import ContextMenu from "./ContextMenu";
import { CLIPBOARD_COMMANDS } from "./Toolbar";
import type { Command } from "../features/keybindings/types";
import { APP_NAME } from "./AboutDialog";
import { t } from "../i18n";

/**
 * AppMenu コンポーネントのプロパティ.
 */
interface AppMenuProps {
  /** 「新しいタブ」を選んだときのハンドラー. */
  onNewTab: () => void;
  /** 「新しいウィンドウ」を選んだときのハンドラー. */
  onNewWindow: () => void;
  /** 「〜について」を選んだときのハンドラー. */
  onAbout: () => void;
  /** コピー, 切り取り, 貼り付けを実行する. 無いとき (キー操作を受け付けない間) は, 項目を出さない. */
  onCommand?: (command: Command) => void;
  /** 「更新を確認」を選んだときのハンドラー. */
  onCheckForUpdates: () => void;
}

/**
 * タブ列の右端に置く, 「≡」のボタンと, アプリのメニュー.
 *
 * メニューには, 新しいウィンドウ, 新しいタブ, コピー, 切り取り, 貼り付け, 更新の確認, 「〜について」を出す.
 * ボタンの下に開く (画面の右端からはみ出さないよう, メニューが位置を直す).
 * 開いているときに, もう一度ボタンを押すと閉じる.
 *
 * @param props - コンポーネントのプロパティ.
 * @returns ボタンと, 開いているメニューのReact要素.
 */
export default function AppMenu({
  onNewTab,
  onNewWindow,
  onAbout,
  onCommand,
  onCheckForUpdates,
}: AppMenuProps): ReactElement {
  const buttonRef = useRef<HTMLButtonElement>(null);
  // メニューを開いている位置 (ボタンの左下). null なら閉じている.
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);

  const toggle = (): void => {
    if (anchor !== null) {
      setAnchor(null);
      return;
    }
    const rect = (
      buttonRef.current as HTMLButtonElement
    ).getBoundingClientRect();
    setAnchor({ x: rect.left, y: rect.bottom });
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="app-menu-button"
        aria-label={t("Menu")}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={toggle}
      >
        ≡
      </button>
      {anchor !== null && (
        <ContextMenu
          x={anchor.x}
          y={anchor.y}
          ignoreRef={buttonRef}
          items={[
            { label: t("New window"), onSelect: onNewWindow },
            { label: t("New tab"), onSelect: onNewTab },
            ...(onCommand
              ? CLIPBOARD_COMMANDS.map(({ command, label }) => ({
                  label: t(label),
                  onSelect: () => onCommand(command),
                }))
              : []),
            { label: t("Check for updates"), onSelect: onCheckForUpdates },
            { label: t("About {name}", { name: APP_NAME }), onSelect: onAbout },
          ]}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}
