/** @file Composition root for the web app: wire the browser's network and storage into the app. */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { HttpTransport, IdbStorage } from "./sync/index.js";
import { App } from "./ui/app.js";
import { applyTheme, readTheme } from "./ui/theme.js";
import "@fontsource-variable/fraunces/wght.css";
import "./ui/styles.css";

applyTheme(readTheme());

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register("/sw.js");
}

const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <App transport={new HttpTransport()} storage={new IdbStorage()} />
    </StrictMode>,
  );
}
