import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/theme.css";
import { ToastProvider } from "./components/ToastProvider";
import { App } from "./App";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </React.StrictMode>
);

// Production-only service worker for the installable app shell.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Offline support is optional; ignore registration failures.
    });
  });
}
