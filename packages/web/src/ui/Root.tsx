/** @file Drawing the app on the page. */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App, type AppProps } from "./App.tsx";
import "./styles.css";
import "./phone.css";

/** Draws the app on the page. */
export class Root {
  /** Draw the app in an element, with what the browser provides. */
  static draw(element: HTMLElement, props: AppProps): void {
    createRoot(element).render(
      <StrictMode>
        <App {...props} />
      </StrictMode>,
    );
  }
}
