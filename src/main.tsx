import "@workspaces/shared/styles.css";
import "@workspaces/shared/app-header.css";
import "@workspaces/shared/empty-state.css";
import "@workspaces/shared/mun.css";
import "@fontsource-variable/figtree";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/source-serif-4";
import { ToastProvider } from "@workspaces/shared";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./skins/base.css";
import "./skins/vinyl/fonts.css";
import "./skins/vinyl/skin.css";
import "./skins/headphones/fonts.css";
import "./skins/headphones/skin.css";
import "./skins/notebook/skin.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
