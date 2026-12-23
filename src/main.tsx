import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initLanguage } from "./i18n";
import "./App.css";

// WebView の標準の右クリックメニュー (再読み込みなど) は出さない. アプリのメニューは, それぞれの画面が出す.
document.addEventListener("contextmenu", (event) => event.preventDefault());

// 画面の言語を、バックエンドから受け取ってから、描く
void initLanguage().then(() => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
