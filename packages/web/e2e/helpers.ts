/** @file Shared steps for end-to-end tests: one account, signed in per test. */

import { createHmac } from "node:crypto";

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

/** What people do in the app, and what they wait for. */
export class Steps {
  /** The port of the server under test, or of one some steps after it: mail comes next, plain HTTP third. */
  static port(after = 0): number {
    const { baseURL = "" } = test.info().project.use;
    return Number(new URL(baseURL).port) + after;
  }

  /** Wait until every change has reached the server. */
  static async synced(page: Page): Promise<void> {
    await expect(
      page.getByRole("status").filter({ hasText: "Synced" }),
    ).toBeVisible();
  }

  /** Add a task through the capture line. */
  static async capture(page: Page, line: string): Promise<void> {
    const input = page.getByRole("textbox", { name: "Add Task" });
    await input.fill(line);
    await input.press("Enter");
    await expect(input).toHaveValue("");
  }

  /** Wait for something to be shown in full, with no side of it off the screen. */
  static async isOnScreen(page: Page, target: Locator): Promise<void> {
    await expect(target).toBeVisible();
    const size = page.viewportSize() ?? { width: 0, height: 0 };
    await expect
      .poll(async () => {
        const box = await target.boundingBox();
        return (
          box !== null &&
          box.x >= 0 &&
          box.y >= 0 &&
          box.x + box.width <= size.width &&
          box.y + box.height <= size.height
        );
      })
      .toBe(true);
  }

  /** Open a part of Settings, and give what it holds. */
  static async openSettings(
    page: Page,
    name:
      | "General"
      | "Appearance"
      | "Notifications"
      | "Security"
      | "People"
      | "Your Data"
      | "Integrations",
  ): Promise<Locator> {
    const part = name === "Your Data" ? "data" : name.toLowerCase();
    await page.goto(`/#/settings/${part}`);
    const region = page
      .getByRole("main", { name: "Settings" })
      .getByRole("region", { name, exact: true });
    await expect(region).toBeVisible();
    return region;
  }

  /** Press something in the More menu of the view. */
  static async pressMore(page: Page, name: string): Promise<void> {
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page
      .getByRole("group", { name: "More" })
      .getByText(name, { exact: true })
      .click();
  }

  /** Answer yes to what is asked before a place is deleted. */
  static async confirmDelete(page: Page, name?: string): Promise<void> {
    await Steps.confirm(page, "Delete", name);
  }

  /** Answer yes to the question before something that is hard to undo. */
  static async confirm(page: Page, verb: string, name?: string): Promise<void> {
    const question = page.getByRole("dialog", {
      name:
        name === undefined
          ? new RegExp(String.raw`^${verb} .*\?$`)
          : `${verb} ${name}?`,
    });
    await question.getByRole("button", { name: verb, exact: true }).click();
    await expect(question).toHaveCount(0);
  }

  /** Where something begins and ends across the page. */
  static async across(
    what: Locator,
  ): Promise<{ readonly start: number; readonly end: number }> {
    const box = await what.boundingBox();
    if (box === null) {
      throw new Error("What is measured is not on the page");
    }
    return { start: box.x, end: box.x + box.width };
  }

  /** Pick one of the names a field of a task offers. */
  static async choose(
    scope: Locator,
    field: string,
    name: string,
  ): Promise<void> {
    await scope.getByRole("button", { name: new RegExp(`^${field}`) }).click();
    const card = scope.locator(".menu-card");
    const item = card.getByRole("button", { name, exact: true });
    await expect(card).toBeVisible();
    // Only so many are shown at once; the rest are found by name.
    const find = card.getByRole("textbox");
    if ((await find.count()) > 0) {
      await find.fill(name);
    }
    await item.click();
  }

  /** Open the details of a task by the button in its row, as a press on its title edits that. */
  static async open(row: Locator): Promise<void> {
    const opens = row.locator(
      ":scope > .open-details, :scope > .table-task > .open-details",
    );
    // The button is there while the mouse is on the row, which can still move away from under it.
    await expect(async () => {
      await row.hover();
      await opens.click({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
  }

  /** Highlight a task for the keys as a mouse does it: a press starts on its title, and Escape leaves that. */
  static async light(row: Locator): Promise<void> {
    await row.locator("> .task-body").click();
    await expect(row.getByRole("textbox")).toBeFocused();
    await row.page().keyboard.press("Escape");
    await expect(row).toHaveClass(/selected/);
  }

  /** Add a project from the sidebar and open it. */
  static async newProject(page: Page, name: string): Promise<void> {
    const projects = page.getByRole("navigation", { name: "Projects" });
    await projects.getByRole("button", { name: "New Project" }).click();
    await page.getByRole("textbox", { name: "New Project" }).fill(name);
    await page.getByRole("textbox", { name: "New Project" }).press("Enter");
    await projects.getByRole("link", { name, exact: true }).click();
    await expect(
      page.getByRole("heading", { level: 1, name, exact: true }),
    ).toBeVisible();
  }

  /** Go to a page in the library, which is on the Manage page. */
  static async library(page: Page, name: string): Promise<void> {
    await page.goto("/#/manage/library");
    await page
      .getByRole("main", { name: "Manage" })
      .getByRole("region", { name: "Library" })
      .getByRole("link", { name, exact: true })
      .click();
  }

  /**
   * Wait until the browser is back from what was open over the page, which takes a moment after it
   * is gone from sight; loading a page before then is called off by the browser.
   */
  static async leftOver(page: Page): Promise<void> {
    await page.waitForFunction(() => {
      const entry: unknown = window.history.state;
      return !(
        typeof entry === "object" &&
        entry !== null &&
        "waymarkOver" in entry
      );
    });
  }

  /** Leave any text field so the keyboard map receives keys. */
  static async blur(page: Page): Promise<void> {
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });
  }
}

/** A finger on a page that has touch. */
export class Finger {
  /** Drag a finger sideways from the middle of what is given, on a page that has touch. */
  static async swipe(
    page: Page,
    target: Locator,
    distance: number,
  ): Promise<void> {
    // In the middle of the screen, clear of the bars and messages at its edges.
    await target.evaluate((element) => {
      element.scrollIntoView({ block: "center" });
    });
    // Rows slide up when one leaves the list; a finger waits for them to be still.
    await target.hover({ trial: true });
    const box = await target.boundingBox();
    const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
    const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
    await Finger.swipeAt(page, [x, y], distance);
  }

  /** Drag a finger sideways from a place on the screen, whatever is there. */
  static async swipeAt(
    page: Page,
    [x, y]: readonly [number, number],
    distance: number,
  ): Promise<void> {
    const session = await page.context().newCDPSession(page);
    const touch = async (
      type: "touchStart" | "touchMove" | "touchEnd",
      at?: number,
    ): Promise<void> => {
      await session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: at === undefined ? [] : [{ x: at, y }],
      });
    };
    await touch("touchStart", x);
    for (let step = 1; step <= 8; step += 1) {
      await touch("touchMove", x + (distance * step) / 8);
    }
    await touch("touchEnd");
    await session.detach();
  }

  /** Drag a finger from the middle of one thing to a height within another, on a page that has touch. */
  static async carry(
    page: Page,
    from: Locator,
    to: Locator,
    height: number,
  ): Promise<void> {
    const start = await from.boundingBox();
    const end = await to.boundingBox();
    if (start === null || end === null) {
      throw new Error("What is carried, or where to, is not on the page");
    }
    const x = start.x + start.width / 2;
    const top = start.y + start.height / 2;
    const bottom = end.y + end.height * height;
    const session = await page.context().newCDPSession(page);
    for (let step = 0; step <= 8; step += 1) {
      await session.send("Input.dispatchTouchEvent", {
        type: step === 0 ? "touchStart" : "touchMove",
        touchPoints: [{ x, y: top + ((bottom - top) * step) / 8 }],
      });
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await session.detach();
  }

  /** Pull a card down by its top edge, on a page that has touch. */
  static async pullDown(
    page: Page,
    card: Locator,
    distance: number,
  ): Promise<void> {
    await card.hover({ trial: true });
    const box = await card.boundingBox();
    const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
    const y = (box?.y ?? 0) + 8;
    const session = await page.context().newCDPSession(page);
    for (let step = 0; step <= 8; step += 1) {
      await session.send("Input.dispatchTouchEvent", {
        type: step === 0 ? "touchStart" : "touchMove",
        touchPoints: [{ x, y: y + (distance * step) / 8 }],
      });
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await session.detach();
  }

  /** Rest a finger on the middle of what is given, long enough to be a hold, on a page that has touch. */
  static async hold(page: Page, target: Locator): Promise<void> {
    // In the middle of the screen, clear of the bars and messages at its edges.
    await target.evaluate((element) => {
      element.scrollIntoView({ block: "center" });
    });
    const box = await target.boundingBox();
    const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
    const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    await page.waitForTimeout(700);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await session.detach();
  }
}

/** Signs people in, and invites others. */
export class Accounts {
  /** The test account; created by the first test that needs it on the fresh server. */
  static readonly owner = {
    name: "e2e",
    password: "quiet river lantern",
  } as const;
  /** The password of everyone who is invited. */
  static readonly guestPassword = "guest harbor window";
  /** Tasks that some tests plan for an hour of today, so that their reminders come when they come. */
  static readonly #plannedToday =
    /Write report|Lunch walk|High water|Slack water/;

  /** Create the account on a fresh server, or sign in to it, and wait for the workspace. */
  static async signIn(
    page: Page,
    account: {
      readonly name: string;
      readonly password: string;
    } = Accounts.owner,
  ): Promise<void> {
    const due = page
      .getByRole("alert")
      .filter({ hasText: "Reminder" })
      .filter({ hasText: Accounts.#plannedToday });
    await page.addLocatorHandler(due, async () => {
      await due.getByRole("button", { name: "Dismiss" }).click();
    });
    await page.goto("/#/inbox");
    await page.getByLabel("Name").fill(account.name);
    await page.getByLabel("Password").fill(account.password);
    await page
      .getByRole("button", { name: /^(Create Account|Sign In)$/ })
      .click();
    await Steps.synced(page);
  }

  /** Invite someone new and sign them in, in a browser of their own. */
  static async invite(
    page: Page,
    browser: Browser,
    name: string,
  ): Promise<{ context: BrowserContext; guest: Page }> {
    const people = await Steps.openSettings(page, "People");
    await people.getByRole("button", { name: "Create Invite Link" }).click();
    const link = await people
      .getByRole("textbox", { name: "Invite Link" })
      .inputValue();
    const context = await browser.newContext();
    const guest = await context.newPage();
    await guest.goto(link);
    await guest.getByLabel("Name").fill(name);
    await guest.getByLabel("Password").fill(Accounts.guestPassword);
    await guest.getByRole("button", { name: "Create Account" }).click();
    await Steps.synced(guest);
    return { context, guest };
  }

  /** What an authenticator app shows for a setup key, now or some steps of 30 seconds later. */
  static codeFor(key: string, later = 0): string {
    const bits = Array.from(key, (char) =>
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        .indexOf(char)
        .toString(2)
        .padStart(5, "0"),
    ).join("");
    const secret = Buffer.from(
      (bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)),
    );
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + later));
    const mac = createHmac("sha1", secret).update(counter).digest();
    const number = mac.readUInt32BE(mac.readUInt8(19) & 0xf) & 0x7fffffff;
    return String(number % 1_000_000).padStart(6, "0");
  }
}
