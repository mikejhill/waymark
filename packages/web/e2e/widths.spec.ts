/** @file A walk through every page and dialog at every width, with long names: nothing is squeezed, cut off, or covered. */

import { expect, test, type Page } from "@playwright/test";

import { Accounts, Steps } from "./helpers.ts";
import { PageLook } from "./page-look.ts";

/** From the narrowest phone to a wide window; 957 is one with the sidebar and not much room beside it. */
const WIDTHS = [320, 390, 600, 760, 820, 957, 1080, 1280, 1600] as const;

/** Every place that has a page of its own. */
const PLACES = [
  "inbox",
  "today",
  "upcoming",
  "completed",
  "history/all",
  "templates",
  "notifications",
  "settings/general",
  "settings/appearance",
  "settings/notifications",
  "settings/security",
  "settings/people",
  "settings/data",
  "settings/integrations",
  "progress",
  "trash",
  "help",
  "manage/projects",
  "manage/filters",
  "manage/filters/new",
  "manage/labels",
  "manage/library",
  "changes",
] as const;

/** Looks at a page at each width. */
class Widths {
  /** A project with long names in it, and with something done and deleted. */
  static async fill(page: Page, name: string): Promise<void> {
    await Steps.newProject(page, name);
    for (const line of [
      "Oil the hinges today",
      "Put the ladder back where the others expect to find it in the morning",
      "Return the borrowed clamps to the neighbor across the water today",
      "Write to the harbor master about the berth, the crane, and the winter storage tomorrow 9am p1 @correspondence @harbor-authority-paperwork",
      "Ask whether the Donaudampfschiffahrtsgesellschaft still has the drawings of the boiler every 3 months p2 @correspondence",
    ]) {
      await Steps.capture(page, line);
    }
    await Steps.blur(page);
    const rows = page.locator(".view li.task");
    await rows.filter({ hasText: "ladder" }).getByRole("checkbox").click();
    await rows.filter({ hasText: "clamps" }).click({ button: "right" });
    await page.getByRole("button", { name: /^Delete/ }).click();
    await expect(rows).toHaveCount(3);
    await Steps.pressMore(page, "Add section");
    await page.keyboard.type(
      "Everything that has to be done before the first frost",
    );
    await page.keyboard.press("Enter");
    await Steps.blur(page);
  }

  /** What is wrong with what is shown, at each width, in a few words each. */
  static async problems(page: Page): Promise<readonly string[]> {
    const found: string[] = [];
    for (const width of WIDTHS) {
      // So tall that all of the page is there to be looked at.
      await page.setViewportSize({ width, height: 4000 });
      const wrong = await page.evaluate<string[]>(
        `(${PageLook.toString()}).problems()`,
      );
      found.push(...wrong.map((what) => `${String(width)}: ${what}`));
    }
    return found;
  }

  /** The cards that open over a list are all on the screen, at a usual height. */
  static async checkCards(page: Page): Promise<void> {
    const row = page.locator(".view li.task").last();
    const openings = {
      display: async () =>
        page.getByRole("button", { name: "Display", exact: true }).click(),
      more: async () =>
        page.getByRole("button", { name: "More", exact: true }).click(),
      menuOfTask: async () => row.click({ button: "right" }),
      dateOfTask: async () => {
        await row.click({ button: "right" });
        await page.keyboard.press("Escape");
        await page.keyboard.press("d");
      },
    };
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 700 });
      for (const [name, open] of Object.entries(openings)) {
        await open();
        const card = page.locator(".menu-card:visible, .row-field").first();
        await expect(card, `${name} at ${String(width)}`).toBeVisible();
        // It may still be on its way up.
        await expect
          .poll(
            async () =>
              page.evaluate<string[]>(`(${PageLook.toString()}).outside()`),
            { message: `${name} at ${String(width)}` },
          )
          .toStrictEqual([]);
        await page.keyboard.press("Escape");
        await expect(card).toHaveCount(0);
      }
    }
  }

  /** Go to a place, and wait for its title. */
  static async open(page: Page, place: string): Promise<void> {
    await page.goto(`/#/${place}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("main[aria-busy]")).toHaveCount(0);
  }
}

test.beforeEach(async ({ page }) => {
  await Accounts.signIn(page);
  await page.setViewportSize({ width: 1280, height: 900 });
});

test.afterEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await Steps.synced(page);
});

test("UX-209 every page fits at any width, with nothing squeezed, cut off, or covered", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await Widths.fill(
    page,
    "Refit of the Harbor Workshop and the Boat Shed behind It",
  );
  // With someone else there, the audit trail has one more filter.
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("group", { name: "Share" });
  await share.getByRole("button", { name: "Add Someone New" }).click();
  await share
    .getByRole("textbox", { name: "Name" })
    .fill("Bartholomew Featherstonehaugh-Cholmondeley");
  await page.keyboard.press("Enter");
  await expect(share.getByRole("listitem")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await Steps.pressMore(page, "Save as template");
  for (const place of PLACES) {
    await Widths.open(page, place);
    if (place === "progress") {
      await page.getByRole("button", { name: "Turn On Progress" }).click();
    }
    expect.soft(await Widths.problems(page), place).toStrictEqual([]);
  }
});

test("UX-209 a project with long names, its layouts, and what opens over it fit at any width", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await Widths.fill(page, "Rigging, Sails, and Everything Else above the Deck");
  const look = async (what: string): Promise<void> => {
    expect.soft(await Widths.problems(page), what).toStrictEqual([]);
    await page.setViewportSize({ width: 1280, height: 900 });
  };
  await look("list");
  for (const layout of [
    "Board",
    "Table",
    "Calendar Week",
    "Calendar Month",
    "List",
  ]) {
    await page.getByRole("button", { name: "Display", exact: true }).click();
    await page.getByLabel("Layout").selectOption({ label: layout });
    await page.keyboard.press("Escape");
    await look(layout);
  }
  await Widths.checkCards(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await Steps.open(page.locator(".view li.task").first());
  for (const layout of ["Board", "Table", "Calendar Week", "List"]) {
    await page.getByRole("button", { name: "Display", exact: true }).click();
    await page.getByLabel("Layout").selectOption({ label: layout });
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("complementary", { name: "Task Details" }),
    ).toBeVisible();
    await look(`${layout} with an open task`);
  }
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "New Task", exact: true }).click();
  await page.keyboard.type("Order the varnish tomorrow 9am p1 ");
  await look("quick add");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("harbor");
  await look("search");
  await page.keyboard.press("Escape");
  await Steps.blur(page);
  await page.keyboard.press("?");
  await expect(
    page.getByRole("dialog", { name: "Keyboard Shortcuts" }),
  ).toBeVisible();
  await look("the list of shortcuts");
  await page.keyboard.press("Escape");
});
