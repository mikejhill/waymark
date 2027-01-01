/** @file What is on the screen, kept in the address and in the browser's history. */

import { useCallback, useEffect, useRef, useState } from "react";

import { AppAddress } from "../shared/app-address.ts";
import { PhoneApp } from "../shared/phone-app.ts";
import { Routes, type ViewRef } from "../workspace/index.ts";
import { BackEntries } from "./back-entries.ts";
import { TaskEntries } from "./task-entries.ts";

/** Links from page to page. */
class HashLinks {
  /** The address in the app that a click leads to in this tab; null for any other click. */
  static followed(event: MouseEvent): string | null {
    const link =
      event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>('a[href^="#"]')
        : null;
    const isPlain =
      event.button === 0 &&
      !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey);
    return link !== null && isPlain && !event.defaultPrevented
      ? link.getAttribute("href")
      : null;
  }
}

/**
 * The current view, kept in the URL hash.
 * @param onLeave - Told when another view comes, also through a link or the browser's history;
 * always the same function.
 */
export function useViewRef(
  onLeave: (to: ViewRef) => void,
): [ViewRef, (ref: ViewRef) => void] {
  const [ref, setRef] = useState(() => Routes.viewOf(window.location.hash));
  const shown = useRef(Routes.hashOf(ref));
  const show = useCallback(
    (next: ViewRef) => {
      if (Routes.hashOf(next) !== shown.current) {
        shown.current = Routes.hashOf(next);
        onLeave(next);
      }
      setRef(next);
    },
    [onLeave],
  );
  useEffect(() => {
    const onHash = (): void => {
      show(Routes.viewOf(window.location.hash));
    };
    // A link in what is open over the page: its entry becomes that of the page it leads to.
    const onClick = (event: MouseEvent): void => {
      const hash = HashLinks.followed(event);
      if (hash !== null && BackEntries.leaveFor(hash)) {
        event.preventDefault();
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      }
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("click", onClick);
    };
  }, [show]);
  const navigate = useCallback(
    (next: ViewRef) => {
      const hash = Routes.hashOf(next);
      if (!BackEntries.leaveFor(hash)) {
        window.location.hash = hash;
      }
      show(next);
    },
    [show],
  );
  return [ref, navigate];
}

/**
 * Give open details an entry in the browser's history, so that Back closes them and goes no further.
 * Moving from one task to another keeps the one entry; a link followed with them open leaves them
 * open; and an entry of details closed since is passed over rather than opening them again.
 * @param openId - The task whose details are open.
 * @param isBehind - Whether another page is in front of them, over their entry.
 * @param show - Told which details the browser's history came to, or null for none; always the same function.
 */
export function useBackCloses(
  openId: string | null,
  isBehind: boolean,
  show: (taskId: string | null) => void,
): void {
  // Which opening of the details is showing, counted up; null while they are closed.
  const live = useRef<number | null>(null);
  const openings = useRef(0);
  useEffect(() => {
    if (openId !== null) {
      if (isBehind) {
        return;
      }
      if (live.current === null) {
        openings.current += 1;
        live.current = openings.current;
      }
      const opening = live.current;
      BackEntries.whenBack(() => {
        if (live.current === opening) {
          TaskEntries.keep({ taskId: openId, opening });
        }
      });
    } else if (live.current !== null) {
      const closed = live.current;
      live.current = null;
      // Closed some other way: the entry goes too, so that Back is not pressed twice.
      BackEntries.whenBack(() => {
        if (TaskEntries.current()?.opening === closed) {
          BackEntries.back();
        }
      });
    }
  }, [openId, isBehind]);
  useEffect(() => {
    const onPop = (): void => {
      if (BackEntries.pop()) {
        return;
      }
      // A link just followed makes an entry with nothing on it; Back or Forward finds one seen.
      if (TaskEntries.isNew()) {
        TaskEntries.see();
        return;
      }
      const entry = TaskEntries.current();
      show(entry?.opening === live.current ? entry.taskId : null);
    };
    window.addEventListener("popstate", onPop);
    BackEntries.start();
    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, [show]);
}

/** Open the task of a notification pressed while the app is already open. */
export function useOpenFromNotification(open: (taskId: string) => void): void {
  useEffect(() => PhoneApp.listen(open), [open]);
  useEffect(() => {
    // Drop the task from the address so a reload does not open it again.
    if (window.location.search !== "") {
      window.history.replaceState(
        null,
        "",
        AppAddress.of(`/${window.location.hash}`),
      );
    }
    if (!("serviceWorker" in navigator)) {
      return;
    }
    const onMessage = (event: MessageEvent<unknown>): void => {
      const taskId = TaskEntries.inMessage(event.data);
      if (taskId !== null) {
        open(taskId);
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => {
      navigator.serviceWorker.removeEventListener("message", onMessage);
    };
  }, [open]);
}
