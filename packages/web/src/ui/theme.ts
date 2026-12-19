/** @file Show a look: the theme, the palette, and the icon in the browser tab. The last one is kept on the device, so the page starts in it. */

import { useEffect, useRef } from "react";

import type { WorkspaceState } from "@waymark/sync";

import {
  hasLook,
  lookOf,
  lookText,
  motionOf,
  markSvg,
  PALETTE_TOKENS,
  paletteOf,
  parseLook,
  setLook,
  USUAL_LOOK,
  type Look,
} from "../workspace/index.js";
import type { Controller } from "./controller.js";

const KEY = "waymark.look";

/** Where the theme was kept before it moved to the account. */
const OLD_KEY = "waymark.theme";

/** Read what the device keeps; a browser can refuse, and then there is nothing. */
function kept(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Keep something on the device if the browser lets us. Only the first paint depends on it. */
function keep(key: string, value: string | null): void {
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
export function readLook(): Look {
  return parseLook(kept(KEY) ?? lookText(USUAL_LOOK));
}

/** Point the browser tab's icon at the palette's own. */
function showIcon(svg: string): void {
  const links = document.querySelectorAll<HTMLLinkElement>("link[rel='icon']");
  for (const link of links) {
    if (link.type === "image/svg+xml") {
      link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    } else {
      // A browser may prefer the file that cannot change its colors.
      link.remove();
    }
  }
}

/** Show a look on the page and in the browser around it. */
export function applyLook(look: Look): void {
  const root = document.documentElement;
  if (look.theme === "system") {
    delete root.dataset["theme"];
  } else {
    root.dataset["theme"] = look.theme;
  }
  const palette = paletteOf(look.palette);
  root.dataset["palette"] = palette.id;
  for (const token of PALETTE_TOKENS) {
    const [light, dark] = palette.colors[token];
    root.style.setProperty(token, `light-dark(${light}, ${dark})`);
  }
  document
    .querySelector("meta[name='theme-color']")
    ?.setAttribute("content", palette.mark[0]);
  showIcon(markSvg(palette));
}

/** Show the account's look, and follow it when another device changes it. */
export function useAccountLook(
  state: WorkspaceState,
  controller: Controller,
  synced: boolean,
): void {
  const loaded = state.project.size > 0;
  const chosen = hasLook(state);
  const text = lookText(lookOf(state));
  const followed = useRef(false);
  const moving = motionOf(state);
  useEffect(() => {
    document.documentElement.dataset["motion"] = moving ? "on" : "off";
  }, [moving]);
  useEffect(() => {
    // Until the account has arrived there is nothing to follow. After that, having nothing
    // chosen means the usual look, as when the first choice is undone.
    if (loaded && (chosen || synced || followed.current)) {
      followed.current = true;
      applyLook(parseLook(text));
      keep(KEY, text);
    }
  }, [loaded, chosen, synced, text]);
  useEffect(() => {
    if (!loaded || !synced) {
      return;
    }
    const { theme } = parseLook(kept(OLD_KEY) ?? "");
    keep(OLD_KEY, null);
    if (!chosen && theme !== "system") {
      controller.run(setLook(controller.context(), { theme }), null);
    }
  }, [loaded, chosen, synced, controller]);
}
