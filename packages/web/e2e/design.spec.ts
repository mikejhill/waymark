/** @file UX tests of the design itself: alignment, contrast and accessibility, the checkbox, and small screens. */

import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { Steps, Accounts } from "./helpers.ts";

/** Where an element is on the screen. */
interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Every place that has a screen of its own. */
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
  "manage/filters/new",
  "manage/labels",
  "manage/library",
  "changes",
] as const;

test.afterEach(async ({ page }) => {
  // Closing the page before a change is sent would lose it for the next test.
  await page.setViewportSize({ width: 1280, height: 720 });
  await Steps.synced(page);
});

/** Measures a screen, and checks it for accessibility. */
class Looks {
  /** Where each match is, in order. */
  static async boxesOf(locator: Locator): Promise<readonly Box[]> {
    return locator.evaluateAll((elements) =>
      elements.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
  }

  /** Where each match's own text starts, whatever its padding. */
  static async textStarts(locator: Locator): Promise<readonly number[]> {
    return locator.evaluateAll((elements) =>
      elements.map((element) => {
        const range = document.createRange();
        // The text, and not a mark in front of it
        range.selectNodeContents(element.lastChild ?? element);
        return Math.round(range.getBoundingClientRect().x);
      }),
    );
  }

  /** How far apart the numbers are; zero when they all line up. */
  static spread(numbers: readonly number[]): number {
    return Math.max(...numbers) - Math.min(...numbers);
  }

  /** Open a screen and wait for its title. */
  static async open(page: Page, place: string): Promise<void> {
    await page.goto(`/#/${place}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }

  /** What an accessibility checker finds wrong on the page, or in a part of it, in a few words each. */
  static async problems(
    page: Page,
    within = "html",
  ): Promise<readonly string[]> {
    await test.step("settle", async () => Looks.#settled(page), {
      timeout: 10_000,
    });
    const { violations } = await test.step(
      "check accessibility",
      async () =>
        new AxeBuilder({ page })
          .include(within)
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          // Checks in this tab; the app has no frames that would need a second one.
          .setLegacyMode()
          .analyze(),
      { timeout: 20_000 },
    );
    return violations.flatMap(({ id, nodes }) =>
      nodes.map(
        ({ target, failureSummary }) =>
          `${id}: ${target.join(" ")}: ${failureSummary ?? ""}`,
      ),
    );
  }

  /** Wait for motion to end, for at most a second: colors are read as they are drawn. */
  static async #settled(page: Page): Promise<void> {
    await page.evaluate(async () =>
      Promise.race([
        Promise.allSettled(
          document.getAnimations().map(async (animation) => animation.finished),
        ),
        new Promise((resolve) => {
          setTimeout(resolve, 1_000);
        }),
      ]).then(() => undefined),
    );
  }
}

test("UX-42 buttons, fields, and text line up", async ({ page }) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Plumb Line");
  await Steps.capture(page, "Level the shelf p1");
  await Steps.capture(page, "Square the frame");

  // Header buttons share a line and a height, and end where the capture line does.
  const header = await Looks.boxesOf(page.locator(".view-actions button"));
  expect(header.length).toBe(3);
  expect(Looks.spread(header.map(({ y }) => y))).toBe(0);
  expect(Looks.spread(header.map(({ height }) => height))).toBe(0);
  const [line] = await Looks.boxesOf(page.locator(".view .capture-field"));
  const last = header.at(-1);
  expect(
    Math.abs(
      (last?.x ?? 0) +
        (last?.width ?? 0) -
        ((line?.x ?? 0) + (line?.width ?? 0)),
    ),
  ).toBeLessThan(1);

  // The sidebar is one column of text, from the first place to the account at its end.
  const sidebar = page.getByRole("complementary").first();
  expect(
    Looks.spread(
      await Looks.textStarts(
        sidebar.locator("nav > ul > li > .nav-link > .nav-name"),
      ),
    ),
  ).toBeLessThanOrEqual(1);
  expect(
    Looks.spread(
      (await Looks.boxesOf(sidebar.locator(".nav-link .count"))).map(
        ({ x, width }) => x + width,
      ),
    ),
  ).toBeLessThan(1);

  // Each task's checkbox is in the same place.
  const checks = await Looks.boxesOf(page.locator(".view li.task .check"));
  expect(Looks.spread(checks.map(({ x }) => x))).toBe(0);

  // A form's fields and its button share one baseline and one height.
  await Looks.open(page, "settings/integrations");
  const form = page.getByRole("region", { name: "API Tokens" });
  const controls = await Looks.boxesOf(
    form.locator("input[type=text], input:not([type]), select, button.primary"),
  );
  expect(controls.length).toBeGreaterThanOrEqual(3);
  expect(Looks.spread(controls.map(({ y }) => y))).toBeLessThan(1);
  expect(Looks.spread(controls.map(({ height }) => height))).toBeLessThan(1);

  await Looks.open(page, "history/all");
  await expect(page.locator(".history li").first()).toBeVisible();
  const times = await Looks.boxesOf(page.locator(".history time"));
  expect(Looks.spread(times.map(({ x }) => x))).toBe(0);
});

test("UX-83 a list keeps its place when a scroll bar comes, and is easy to read", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Long Shelf");
  await Steps.capture(page, "First on the shelf");
  const first = page.locator(".view li.task").first();
  const before = await first.boundingBox();
  await page.setViewportSize({ width: 1280, height: 240 });
  await expect
    .poll(async () =>
      page
        .locator("main.view")
        .evaluate((view) => view.scrollHeight > view.clientHeight),
    )
    .toBe(true);
  const after = await first.boundingBox();
  expect(after?.x).toBe(before?.x);
  expect(after?.width).toBe(before?.width);

  const sizes = await page
    .locator("body *:visible")
    .evaluateAll((all) =>
      all
        .filter((one) =>
          [...one.childNodes].some(
            (node) =>
              node.nodeType === Node.TEXT_NODE &&
              node.textContent?.trim() !== "",
          ),
        )
        .map((one) => parseFloat(getComputedStyle(one).fontSize)),
    );
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12.5);
  await expect(first.locator(".task-title")).toHaveCSS("font-size", "14.5px");
});

test("UX-73 every page has the same two edges on a wide screen", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.capture(page, "Widen the path today");
  await page.setViewportSize({ width: 1800, height: 900 });
  const edges = new Set<string>();
  for (const place of PLACES) {
    await Looks.open(page, place);
    const boxes = await Looks.boxesOf(page.locator("main.view > *:visible"));
    expect(boxes.length, place).toBeGreaterThan(0);
    for (const { x, width } of boxes) {
      edges.add(`${String(Math.round(x))} to ${String(Math.round(x + width))}`);
    }
  }
  expect([...edges]).toHaveLength(1);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`UX-43 every screen can be read and used with assistive technology in the ${colorScheme} theme`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme });
    await page.goto("/#/inbox");
    await expect(page.getByLabel("Password")).toBeVisible();
    expect.soft(await Looks.problems(page), "sign in").toEqual([]);
    await Accounts.signIn(page);
    await Steps.newProject(
      page,
      colorScheme === "light" ? "Daylight" : "Nightfall",
    );
    await Steps.capture(page, "Read the map today p1 @outdoors");
    await Steps.capture(page, "Pack the lamp yesterday p2");
    await Steps.capture(page, "Oil the hinges p3");
    await Steps.capture(page, "Fold the tent");
    await page
      .locator("li.task", { hasText: "Fold the tent" })
      .getByRole("checkbox")
      .click();
    expect.soft(await Looks.problems(page), "a project").toEqual([]);

    const line = page.getByRole("textbox", { name: "Add Task" });
    await line.pressSequentially("Plan #");
    await expect(page.getByRole("listbox")).toBeVisible();
    expect.soft(await Looks.problems(page), "the list of projects").toEqual([]);
    await line.press("Escape");
    await line.clear();

    await page.getByRole("button", { name: "More", exact: true }).click();
    expect.soft(await Looks.problems(page), "the More menu").toEqual([]);
    await page.keyboard.press("Escape");
    for (const layout of ["Board", "Table", "Calendar Week"]) {
      await page.getByRole("button", { name: "Display", exact: true }).click();
      await page.getByLabel("Layout").selectOption({ label: layout });
      expect.soft(await Looks.problems(page), layout).toEqual([]);
      await page.keyboard.press("Escape");
    }
    await page.getByRole("button", { name: "Display", exact: true }).click();
    await page.getByLabel("Layout").selectOption({ label: "List" });
    await page.keyboard.press("Escape");
    await page
      .locator("li.task", { hasText: "Read the map" })
      .locator(".task-body")
      .click();
    await expect(
      page.getByRole("complementary", { name: "Task Details" }),
    ).toBeVisible();
    expect.soft(await Looks.problems(page), "the task panel").toEqual([]);
    await page.getByRole("button", { name: /^Date/ }).click();
    // An open menu covers parts of what is behind it, which then look too small to press.
    expect
      .soft(await Looks.problems(page, ".menu-card"), "the date picker")
      .toEqual([]);
    await page.keyboard.press("Escape");
    await page
      .getByRole("complementary", { name: "Task Details" })
      .getByRole("button", { name: "Close" })
      .click();

    await page.getByRole("button", { name: "Share", exact: true }).click();
    expect.soft(await Looks.problems(page), "sharing").toEqual([]);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "New Task" }).click();
    expect.soft(await Looks.problems(page), "quick add").toEqual([]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+k");
    expect.soft(await Looks.problems(page), "search").toEqual([]);
    await page.keyboard.press("Escape");
    for (const place of PLACES) {
      await Looks.open(page, place);
      expect.soft(await Looks.problems(page), place).toEqual([]);
    }
  });
}

test("UX-44 the square checkbox completes a task and shows it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Checkpoints");
  await Steps.capture(page, "Reach the ridge p2");
  const row = page.locator("li.task", { hasText: "Reach the ridge" });
  const check = row.getByRole("checkbox", { name: /Reach the ridge/ });
  const [box] = await Looks.boxesOf(check);
  expect(box?.width).toBe(box?.height);
  // The check is there before the task is done, so the square says what pressing it does.
  await expect(check.locator("path")).toBeVisible();
  await expect(check).not.toBeChecked();

  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByLabel("Show Completed").check();
  await page.keyboard.press("Escape");
  await check.click();
  await expect(check).toBeChecked();
  await expect(row.locator(".task-title")).toHaveCSS(
    "text-decoration-line",
    "line-through",
  );
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(check).not.toBeChecked();
});

test("UX-45 a phone shows the list first, with every place one press away", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Pocket Map");
  await Steps.capture(
    page,
    "A task with a long title that has to wrap on a narrow screen tomorrow 9am p1 @narrow",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = async (): Promise<number> =>
    page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
  expect(await overflow()).toBeLessThanOrEqual(0);
  const [title] = await Looks.boxesOf(page.getByRole("heading", { level: 1 }));
  expect(title?.y).toBeLessThan(120);

  // The bar at the bottom has what is used most, and the menu has every other place.
  await Steps.blur(page);
  const bar = page.getByRole("navigation", { name: "Quick Access" });
  await bar.getByRole("link", { name: "Today" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Today" }),
  ).toBeVisible();
  const upcoming = page.getByRole("link", { name: /^Upcoming/ });
  await expect(upcoming).toBeHidden();
  await bar.getByRole("button", { name: "Menu" }).click();
  await upcoming.click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Upcoming" }),
  ).toBeVisible();
  await expect(upcoming).toBeHidden();
  for (const place of PLACES) {
    await Looks.open(page, place);
    expect.soft(await overflow(), place).toBeLessThanOrEqual(0);
  }
});

test("the parts of Settings are big enough for a finger", async ({ page }) => {
  await Accounts.signIn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await Looks.open(page, "settings/appearance");
  const tabs = await Looks.boxesOf(page.locator(".tabs a"));
  expect(tabs.length).toBeGreaterThan(1);
  expect(Math.min(...tabs.map(({ height }) => height))).toBeGreaterThanOrEqual(
    40,
  );
});

test("a panel over the page closes on a short window, and gives the focus back", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.setViewportSize({ width: 1280, height: 320 });
  const panel = page.getByRole("dialog");
  for (const name of ["New Task", "Search"]) {
    const button = page.getByRole("button", { name, exact: true });
    await button.click();
    await expect(panel.getByRole("textbox").first()).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(button).toBeFocused();
  }
});

test("a menu closes with Escape, a press elsewhere, or a choice", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Side Trail");
  const button = page.getByRole("button", { name: "More", exact: true });
  const card = page.getByRole("group", { name: "More" });
  await button.click();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(button).toBeFocused();
  await button.click();
  await page.getByRole("heading", { level: 1 }).click();
  await expect(card).toHaveCount(0);
  await Steps.pressMore(page, "Favorite");
  await expect(card).toHaveCount(0);
});
