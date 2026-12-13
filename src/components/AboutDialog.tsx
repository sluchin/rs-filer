import type { ReactElement } from "react";
import type { AppInfo } from "../services/about";
import Modal from "./Modal";

/** アプリの名前 (メニューの「〜について」の項目に出す). */
export const APP_NAME = "rsfiler";
/** ライセンスの名前 (`src-tauri/Cargo.toml` の `license`). */
export const LICENSE = "GPL-3.0-or-later";
/** ソースコードのリポジトリ. */
export const REPOSITORY = "https://github.com/sluchin/rs-filer";

/**
 * AboutDialog コンポーネントのプロパティ.
 */
interface AboutDialogProps {
  /** 表示する名前とバージョン. */
  info: AppInfo;
  /** 閉じるハンドラー. */
  onClose: () => void;
}

/**
 * アプリの名前, バージョン, ライセンス, リポジトリを出すダイアログ.
 *
 * @param props - コンポーネントのプロパティ.
 * @returns ダイアログのReact要素.
 */
export default function AboutDialog({
  info,
  onClose,
}: AboutDialogProps): ReactElement {
  return (
    <Modal title={`${info.name} について`} onClose={onClose}>
      <dl className="about">
        <dt>バージョン</dt>
        <dd>{info.version}</dd>
        <dt>ライセンス</dt>
        <dd>{LICENSE}</dd>
        <dt>リポジトリ</dt>
        <dd>{REPOSITORY}</dd>
      </dl>
      <button type="button" autoFocus onClick={onClose}>
        閉じる
      </button>
    </Modal>
  );
}
