import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initLanguage } from "./i18n";
import "./App.css";

// 画面の言語を、バックエンドから受け取ってから、描く
void initLanguage().then(() => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
