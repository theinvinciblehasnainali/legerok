import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initTheme } from "./lib/theme";
import "./index.css";

initTheme();

// Prevent browser-like reloads, history navigation, print, and WebView2's
// default context menu outside editable inputs / text selections.
window.addEventListener(
  "keydown",
  (e) => {
    const key = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    const isReload = key === "f5" || (mod && key === "r");
    const isPrint = mod && key === "p";
    const isHistoryNav =
      e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight");

    if (isReload || isPrint || isHistoryNav) {
      e.preventDefault();
    }
  },
  { capture: true }
);

window.addEventListener("contextmenu", (e) => {
  const target = e.target as HTMLElement | null;
  if (target?.closest("input, textarea, [contenteditable='true']")) return;
  const selection = window.getSelection()?.toString();
  if (selection && selection.length > 0) return;
  e.preventDefault();
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
