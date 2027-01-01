/** @file Show a look: the theme, the palette, and the icon in the browser tab. The last one is kept on the device, so the page starts in it. */

import type { WorkspaceState } from "@waymark/sync";
import { useEffect, useRef } from "react";

import { PhoneApp } from "../shared/phone-app.ts";
import { Looks, Palettes, Preferences, type Look } from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";
import { Motion } from "./motion.ts";

/** The look this device shows, and the last one it had. */
export class DeviceLook {
  static readonly key = "waymark.look";
  /** Where the theme was kept before it moved to the account. */
  static readonly oldKey = "waymark.theme";

  /** Read what the device keeps; a browser can refuse, and then there is nothing. */
  static kept(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  /** Keep something on the device if the browser lets us. Only the first paint depends on it. */
  static keep(key: string, value: string | null): void {
    try {
      if (value === null) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, value);
      }
    } catch {
      // Full or blocked storage: the account still has the look.
    }
  }

  /** The look this device showed last. */
  static read(): Look {
    return Looks.parse(
      DeviceLook.kept(DeviceLook.key) ?? Looks.textOf(Looks.usual),
    );
  }

  /** Show a look on the page and in the browser around it. */
  static show(look: Look): void {
    const root = document.documentElement;
    if (look.theme === "system") {
      delete root.dataset["theme"];
    } else {
      root.dataset["theme"] = look.theme;
    }
    const palette = Palettes.of(look.palette);
    root.dataset["palette"] = palette.id;
    for (const token of Palettes.tokens) {
      const [light, dark] = palette.colors[token];
      root.style.setProperty(token, `light-dark(${light}, ${dark})`);
    }
    root.style.setProperty("--ground", palette.mark[0]);
    document
      .querySelector("meta[name='theme-color']")
      ?.setAttribute("content", palette.mark[0]);
    DeviceLook.#showIcon(Palettes.markSvg(palette));
    PhoneApp.paint();
  }

  /** Point the browser tab's icon at the palette's own. */
  static #showIcon(svg: string): void {
    const links =
      document.querySelectorAll<HTMLLinkElement>("link[rel='icon']");
    for (const link of links) {
      if (link.type === "image/svg+xml") {
        link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      } else {
        // A browser may prefer the file that cannot change its colors.
        link.remove();
      }
    }
  }
}

/** Show the account's look, and follow it when another device changes it. */
export function useAccountLook(
  state: WorkspaceState,
  controller: Controller,
  synced: boolean,
): void {
  const loaded = state.project.size > 0;
  const chosen = Looks.isChosen(state);
  const text = Looks.textOf(Looks.of(state));
  const followed = useRef(false);
  const pace = new Preferences(state).motion();
  useEffect(() => {
    Motion.show(pace);
  }, [pace]);
  useEffect(() => {
    // Until the account has arrived there is nothing to follow. After that, having nothing
    // chosen means the usual look, as when the first choice is undone.
    if (loaded && (chosen || synced || followed.current)) {
      followed.current = true;
      DeviceLook.show(Looks.parse(text));
      DeviceLook.keep(DeviceLook.key, text);
    }
  }, [loaded, chosen, synced, text]);
  useEffect(() => {
    if (!loaded || !synced) {
      return;
    }
    const { theme } = Looks.parse(DeviceLook.kept(DeviceLook.oldKey) ?? "");
    DeviceLook.keep(DeviceLook.oldKey, null);
    if (!chosen && theme !== "system") {
      controller.run(Looks.set(controller.context(), { theme }), null);
    }
  }, [loaded, chosen, synced, controller]);
}
