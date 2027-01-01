/** @file Tests for a reminder whose file cannot be had. */

import type { Notification } from "@waymark/core";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import { ReminderCard } from "../../src/ui/LaterParts.tsx";

vi.mock("../../src/ui/ReminderCard.tsx", () => {
  throw new Error("Failed to fetch");
});

describe("a reminder whose file cannot be had", () => {
  it("still says what the reminder is for, and leads to the list", async () => {
    const latest: Notification = {
      id: "n1",
      taskId: "t1",
      title: "Check the oven",
      at: "2026-01-05T12:00:00.000Z",
      readAt: null,
      snoozedUntil: null,
      createdAt: "2026-01-05T12:00:00.000Z",
      updatedAt: "2026-01-05T12:00:00.000Z",
      deletedAt: null,
    };
    const place = document.createElement("div");
    const root = createRoot(place);
    await act(async () => {
      root.render(createElement(ReminderCard, { latest, others: 0 }));
      await Promise.resolve();
    });
    const alert = place.querySelector("[role=alert]");
    expect(alert?.textContent).toBe("Check the oven");
    expect(alert?.querySelector("a")?.getAttribute("href")).toBe(
      "#/notifications",
    );
    act(() => {
      root.unmount();
    });
  });
});
