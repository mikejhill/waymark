/** @file Composition root for the web app: wire the browser's network and storage into the app. */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { HttpTransport, IdbStorage, LocalUserMemory } from "./sync/index.ts";
import { App } from "./ui/app.tsx";
import { applyLook, readLook } from "./ui/theme.ts";
import "./ui/styles.css";

applyLook(readLook());

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register("/sw.js").catch(() => {
    // A browser refuses while it does not trust the certificate; Waymark then needs a connection to open.
  });
}

const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <App
        transport={new HttpTransport()}
        storage={new IdbStorage()}
        memory={new LocalUserMemory()}
      />
    </StrictMode>,
  );
}
