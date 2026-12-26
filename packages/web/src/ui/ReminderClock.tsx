/** @file What the app keeps right while it is open: the account's time zone and date format, and reminders on time. */

import { AccountSettings } from "@waymark/sync";
import { useEffect } from "react";

import {
  DateFormats,
  NotificationChanges,
  NotificationLists,
  SettingActions,
} from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";
import { DeviceTime } from "./device-time.ts";
import {
  useEngine,
  useNow,
  useSyncStatus,
  useWorkspaceState,
} from "./WorkspaceStore.tsx";

/** The server looks for reminders every few seconds; ask it just after that. */
const REMINDER_GRACE_MS = 6_000;

/** Keep the account's time zone and date format set, and sync right after each reminder comes due. */
export function useReminderClock(controller: Controller): void {
  const engine = useEngine();
  const state = useWorkspaceState();
  const synced = useSyncStatus().state === "synced";
  const now = useNow();
  const zoneMissing =
    synced &&
    state.project.size > 0 &&
    new AccountSettings(state).timeZoneName() === null;
  useEffect(() => {
    if (zoneMissing) {
      controller.run(
        new NotificationChanges(controller.context()).setTimeZone(
          DeviceTime.zone(),
        ),
        null,
      );
    }
  }, [zoneMissing, controller]);
  // Set from the first device, so the server reads typed dates the way they are shown here.
  const formatMissing =
    synced &&
    state.project.size > 0 &&
    new AccountSettings(state).dateFormat() === null;
  useEffect(() => {
    if (formatMissing) {
      controller.run(
        new SettingActions(controller.context()).set(
          "dateFormat",
          DateFormats.regional,
        ),
        null,
      );
    }
  }, [formatMissing, controller]);
  useEffect(() => {
    const current = new Date();
    // `now` ticks every minute, so looking a little further than that misses nothing.
    const next = new NotificationLists(state).nextReminder(current, 70_000);
    if (next === null) {
      return;
    }
    const handle = setTimeout(
      () => {
        void engine.sync();
      },
      next.getTime() - current.getTime() + REMINDER_GRACE_MS,
    );
    return () => {
      clearTimeout(handle);
    };
  }, [engine, state, now]);
}
