/** @file End-to-end evidence for the UX contract (docs/design/ux-contract.md). */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { connect } from "node:net";

import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";

import { FakeProvider } from "./fake-provider.ts";
import { Accounts, Steps, Finger } from "./helpers.ts";

test.describe.configure({ mode: "serial" });

// Tests share one account: closing the page before a change is sent would lose
// the change and leave the next test with the state it meant to undo.
test.afterEach(async ({ page }) => {
  await Steps.synced(page);
});

test("UX-01 first run creates the owner account and opens the workspace", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Create Your Account" }),
  ).toBeVisible();
  await Accounts.signIn(page);
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
});

test("UX-14 an empty view says what to do next", async ({ page }) => {
  await Accounts.signIn(page);
  await page.goto("/#/upcoming");
  await expect(
    page.getByText("Nothing here yet. Add a task below."),
  ).toBeVisible();
});

test("UX-02 one typed line becomes a task with its date, project, label, and priority", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page
    .getByRole("navigation", { name: "Projects" })
    .getByRole("button", { name: "New Project" })
    .click();
  await page.getByRole("textbox", { name: "New Project" }).fill("Home");
  await page.getByRole("textbox", { name: "New Project" }).press("Enter");
  await page.getByRole("link", { name: /^Inbox/ }).click();
  const input = page.getByRole("textbox", { name: "Add Task" });
  await input.fill("Pay rent tomorrow 9am #Home p1 @bills");
  const fields = page.getByRole("group", { name: "New Task Details" });
  await expect(
    fields.getByRole("button", { name: "Date: Tomorrow 9am" }),
  ).toBeVisible();
  await expect(
    fields.getByRole("button", { name: "Project: Home" }),
  ).toBeVisible();
  await expect(fields).toContainText("bills");
  await input.press("Enter");
  await page.getByRole("link", { name: "Home", exact: true }).click();
  const row = page.locator("li.task", { hasText: "Pay rent" });
  await expect(row).toContainText("Tomorrow 9am");
  await expect(row).toContainText("@bills");
  await expect(row.getByRole("checkbox")).toHaveClass(/p1/);
});

test("UX-03 pressing a recognized part keeps it as plain text", async ({
  page,
}) => {
  await Accounts.signIn(page);
  const input = page.getByRole("textbox", { name: "Add Task" });
  await input.fill("Read Monday Morning Memo");
  await page.getByRole("button", { name: "Keep “Monday” as Text" }).click();
  await input.press("Enter");
  await expect(
    page.locator("li.task", { hasText: "Read Monday Morning Memo" }),
  ).not.toContainText("Monday 9");
});

test("UX-04 Today lists today's tasks and dates new ones today", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/today");
  await Steps.capture(page, "Water plants");
  const row = page.locator("li.task", { hasText: "Water plants" });
  await expect(row).toContainText("Today");
  await expect(
    page.getByRole("heading", { name: "Today", level: 1 }),
  ).toBeVisible();
});

test("UX-05 completing a task offers Undo, which brings it back", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.capture(page, "Sort mail");
  await page.getByRole("checkbox", { name: "Complete Sort mail" }).click();
  await expect(page.locator("li.task", { hasText: "Sort mail" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("li.task", { hasText: "Sort mail" })).toHaveCount(
    1,
  );
});

test("UX-06 deleted tasks go to the Trash and can be restored", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.capture(page, "Old errand");
  await Steps.open(page.locator("li.task", { hasText: "Old errand" }));
  await page.getByRole("button", { name: "More for This Task" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await Steps.library(page, "Trash");
  await page
    .locator("li.task", { hasText: "Old errand" })
    .getByRole("button", { name: "Restore" })
    .click();
  await page.getByRole("link", { name: /^Inbox/ }).click();
  await expect(page.locator("li.task", { hasText: "Old errand" })).toHaveCount(
    1,
  );
});

test("UX-80 a deleted project comes back from the Trash with its tasks", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Tide Pools");
  await Steps.capture(page, "Count the starfish");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Delete project" }).click();
  await Steps.confirmDelete(page, "Tide Pools");
  await Steps.library(page, "Trash");
  const pools = page.getByRole("listitem", { name: "Project Tide Pools" });
  await expect(pools).toContainText("deleted today");
  await pools.getByText("1 task").click();
  await expect(pools).toContainText("Count the starfish");
  await pools
    .getByRole("button", { name: "Restore Task Count the starfish" })
    .click();
  await expect(page.locator(".toast")).toContainText(
    "Restored Count the starfish in Tide Pools",
  );
  await page.getByRole("button", { name: "Undo" }).click();
  await pools.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(pools).toHaveCount(0);
  await page.getByRole("link", { name: /^Tide Pools/ }).click();
  await expect(
    page.locator("li.task", { hasText: "Count the starfish" }),
  ).toHaveCount(1);
});

test("UX-07 the keyboard selects, prioritizes, opens, completes, and shows help", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/query/search%3A%20Keyboard");
  await page.goto("/#/inbox");
  await Steps.capture(page, "Keyboard task");
  await Steps.blur(page);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  const row = page.locator("li.task", { hasText: "Keyboard task" });
  await expect(row).toHaveClass(/selected/);
  await page.keyboard.press("2");
  await expect(row.getByRole("checkbox")).toHaveClass(/p2/);
  await page.keyboard.press("o");
  await expect(
    page.getByRole("complementary", { name: "Task Details" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("complementary", { name: "Task Details" }),
  ).toHaveCount(0);
  await page.keyboard.press("e");
  await expect(row).toHaveCount(0);
  const keys = page.getByRole("dialog", { name: "Keyboard Shortcuts" });
  await page.keyboard.press("?");
  await expect(keys.getByText("Add a task", { exact: true })).toBeInViewport();
  await page.keyboard.press("?");
  await expect(keys).toHaveCount(0);
  await expect(page).toHaveURL(/#\/inbox$/);
  await page.keyboard.press("g");
  await page.keyboard.press("t");
  await expect(page).toHaveURL(/#\/today$/);
});

test("UX-08 the palette runs a query that can be saved as a filter", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.keyboard.press("Control+k");
  const search = page.getByRole("textbox", { name: "Search or Run a Command" });
  await search.fill("#Home & p1");
  await page.getByRole("button", { name: /Run as Filter/ }).click();
  await expect(page.locator("li.task", { hasText: "Pay rent" })).toHaveCount(1);
  await page.getByRole("button", { name: "Save as Filter" }).click();
  await page
    .getByRole("textbox", { name: "Save as Filter" })
    .fill("Urgent at Home");
  await page.getByRole("textbox", { name: "Save as Filter" }).press("Enter");
  await page
    .getByRole("navigation", { name: "Filters" })
    .getByRole("link", { name: "Urgent at Home" })
    .click();
  await expect(page.locator("li.task", { hasText: "Pay rent" })).toHaveCount(1);
});

test("UX-12 a broken query explains itself without breaking the view", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/query/today%20%26%20milk%20%7C%20p1");
  await expect(page.getByRole("alert")).toHaveText(/^Unknown filter "milk"/);
  await expect(page.locator(".query-chip mark")).toHaveText("milk");

  // Pressing the query leaves the part that is wrong selected, so typing replaces it.
  await page.getByRole("button", { name: "today & milk | p1" }).click();
  const query = page.getByRole("textbox", { name: "Query" });
  await expect(query).toBeFocused();
  await page.keyboard.type("@milk");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/query\/today%20%26%20%40milk%20%7C%20p1$/);
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.goto("/#/query/today%20%26%20(");
  await expect(page.getByRole("alert")).toHaveText("Expected a filter here");
  await expect(page.locator(".query-chip mark.missing")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Add Task" })).toBeVisible();
});

test("UX-09 a task is edited as one line in its panel", async ({ page }) => {
  await Accounts.signIn(page);
  await Steps.capture(page, "Draft letter");
  await Steps.open(page.locator("li.task", { hasText: "Draft letter" }));
  await Doings.editAsText(page);
  const line = page.getByRole("textbox", { name: "Task Line" });
  await expect(line).toHaveValue("Draft letter");
  await line.fill("Draft cover letter p3 @writing");
  await line.press("Enter");
  const row = page.locator("li.task", { hasText: "Draft cover letter" });
  await expect(row).toContainText("@writing");
  await expect(row.getByRole("checkbox")).toHaveClass(/p3/);
});

test("UX-13 projects hold sections, and sub-tasks sit under their parent", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Garden");
  await page.getByRole("textbox", { name: "Add section" }).press("Enter");
  await Steps.capture(page, "Weed beds /Garden");
  await expect(
    page
      .getByRole("region", { name: "Garden" })
      .locator("li.task", { hasText: "Weed beds" }),
  ).toBeVisible();
  await Steps.open(page.locator("li.task", { hasText: "Weed beds" }));
  await page.getByRole("button", { name: "Add a sub-task" }).click();
  const subtask = page.getByRole("textbox", { name: "New Sub-Task" });
  await subtask.fill("Buy gloves");
  await subtask.press("Enter");
  await expect(
    page
      .getByRole("region", { name: "Garden" })
      .locator("li.task", { hasText: "Buy gloves" }),
  ).toBeVisible();
});

test("UX-10 changes made offline show at once and sync when the connection returns", async ({
  page,
  context,
}) => {
  await Accounts.signIn(page);
  await context.setOffline(true);
  await Steps.capture(page, "Offline idea");
  await expect(
    page.locator("li.task", { hasText: "Offline idea" }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("status").filter({ hasText: "Offline" }),
  ).toBeVisible({ timeout: 10_000 });
  // In words, with what it means for what was typed, on a phone's folded bar too.
  await expect(page.getByRole("status")).toContainText(
    "1 change is kept on this device",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("status")).toContainText("Offline");
  await expect(page.getByRole("status")).toBeInViewport();
  await context.setOffline(false);
  await expect(
    page.getByRole("status").filter({ hasText: "Synced" }),
  ).toBeVisible({ timeout: 15_000 });
  // While all is well there is nothing to look at.
  await expect(page.locator(".connection")).toHaveCount(0);
});

test("UX-86 the version opens what is new in it", async ({ page }) => {
  await Accounts.signIn(page);
  await page.getByRole("link", { name: /^v\d+\.\d+\.\d+$/ }).click();
  const news = page.getByRole("main", { name: "What Is New" });
  await expect(news.getByRole("region").first()).toContainText("In Use");
  await expect(
    news.getByRole("region", { name: "Version 1.4.0" }),
  ).toContainText("Log the certificate's fingerprint.");
});

test("UX-81 Waymark opens without a connection, and sends what was changed later", async ({
  page,
  context,
}) => {
  await Accounts.signIn(page);
  await Steps.capture(page, "Written on land");
  await Steps.synced(page);
  await page.waitForFunction(async () => {
    const { active } = await navigator.serviceWorker.ready;
    return active?.state === "activated";
  });
  await page.goto("about:blank");

  await context.setOffline(true);
  await page.goto("/#/inbox");
  await expect(
    page.locator("li.task", { hasText: "Written on land" }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("status").filter({ hasText: "Offline" }),
  ).toBeVisible({ timeout: 10_000 });
  // The screens that come later are on the device too.
  await page.goto("/#/help");
  await expect(page.getByRole("main", { name: "Help" })).toBeVisible();
  await page.goto("/#/inbox");
  await Steps.open(page.locator("li.task", { hasText: "Written on land" }));
  await page.keyboard.press("d");
  await expect(
    page.getByRole("textbox", { name: "Type a Date" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await Steps.capture(page, "Written at sea");
  // It shows before the device has written it down, which a reload at once would interrupt.
  await page.waitForFunction(
    async () =>
      new Promise<boolean>((resolve) => {
        const opening = indexedDB.open("waymark");
        opening.onsuccess = () => {
          const reading = opening.result
            .transaction("kv")
            .objectStore("kv")
            .getAll(IDBKeyRange.bound(["queue"], ["queue", []]));
          reading.onsuccess = () => {
            opening.result.close();
            resolve(JSON.stringify(reading.result).includes("Written at sea"));
          };
        };
      }),
  );
  // Again from the start, with a change that only this device has.
  await page.reload();
  await expect(
    page.locator("li.task", { hasText: "Written at sea" }),
  ).toHaveCount(1);
  await context.setOffline(false);
  await Steps.synced(page);

  // Once signed out, nothing is shown without the server.
  const general = await Steps.openSettings(page, "General");
  await general.getByRole("button", { name: "Sign Out" }).click();
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Can't Reach Waymark" }),
  ).toBeVisible();
  await context.setOffline(false);
  await Accounts.signIn(page);
});

test("UX-11 changes reach another signed-in browser", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.capture(page, "Shared thought");
  const other = await browser.newPage();
  await Accounts.signIn(other);
  await expect(
    other.locator("li.task", { hasText: "Shared thought" }),
  ).toHaveCount(1);
  await other.close();
});

test("UX-15 a view's display options change it at once and are kept", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  await Steps.capture(page, "Display alpha @zeta");
  await Steps.capture(page, "Display beta @eta");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const options = page.getByRole("group", { name: "Display Options" });
  await options.getByLabel("Group By").selectOption("label");
  await expect(page.getByRole("region", { name: "@eta" })).toBeVisible();
  await expect(page.getByRole("region", { name: "@zeta" })).toBeVisible();
  await Steps.synced(page);
  await page.reload();
  await expect(page.getByRole("region", { name: "@eta" })).toBeVisible();
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await options.getByLabel("Group By").selectOption("default");
  await expect(page.getByRole("region", { name: "@eta" })).toHaveCount(0);
});

test("UX-15 sorting and grouping keep sub-tasks under their task, placed by the most urgent", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Trawl Barn");
  await Steps.capture(page, "Coil the lines p2");
  await Steps.capture(page, "Mend the nets p3");
  await Steps.blur(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+Q");
  await page.keyboard.type("Buy twine p1");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const rows = page.locator(".view li.task");
  // The sub-task is the most urgent, so its task goes before one that is more urgent by itself.
  const isNested = async (): Promise<void> => {
    await expect(rows).toHaveText([
      /Mend the nets/,
      /Buy twine/,
      /Coil the lines/,
    ]);
    const parent = await Steps.across(rows.nth(0));
    const child = await Steps.across(rows.nth(1));
    expect(child.start).toBeGreaterThan(parent.start);
  };
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const options = page.getByRole("group", { name: "Display Options" });
  await options.getByLabel("Sort By").selectOption("priority");
  await isNested();
  await options.getByLabel("Sort By").selectOption("default");
  await options.getByLabel("Group By").selectOption("priority");
  await expect(page.getByRole("region", { name: "Priority 1" })).toContainText(
    "Buy twine",
  );
  await isNested();
  await page.setViewportSize({ width: 390, height: 800 });
  await isNested();
  await page.setViewportSize({ width: 1280, height: 720 });

  // An urgent sub-task takes its task to another group, and the line for the next one goes along.
  await Steps.capture(page, "Tar the ropes p4");
  await Steps.blur(page);
  const tar = rows.filter({ hasText: "Tar the ropes" });
  await tar.hover();
  await tar
    .getByRole("button", { name: "Add Sub-Task to Tar the ropes" })
    .click();
  await page.keyboard.type("Heat the tar p1");
  await page.keyboard.press("Enter");
  const urgent = page.getByRole("region", { name: "Priority 1" });
  await expect(urgent).toContainText("Tar the ropes");
  await expect(
    urgent.getByRole("textbox", { name: "New Sub-Task" }),
  ).toBeFocused();
  await page.keyboard.type("Eat lunch");
  await page.keyboard.press("Enter");
  await expect(rows.filter({ hasText: "Eat lunch" })).toHaveCount(1);
  await page.keyboard.press("Escape");
});

test("UX-16 completed tasks are listed by day and can be reopened", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  await Steps.capture(page, "Finish the fence");
  await page
    .getByRole("checkbox", { name: "Complete Finish the fence" })
    .click();
  await Steps.library(page, "Completed");
  const row = page.locator("li.task", { hasText: "Finish the fence" });
  await expect(row.getByRole("checkbox")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await row.getByRole("checkbox").click();
  await expect(row).toHaveCount(0);
  await page.goto("/#/inbox");
  await expect(
    page.locator("li.task", { hasText: "Finish the fence" }),
  ).toHaveCount(1);
});

test("UX-17 favorites, the home view, and archiving keep the sidebar tidy", async ({
  page,
}) => {
  await Accounts.signIn(page);
  const projects = page.getByRole("navigation", { name: "Projects" });
  await projects.getByRole("button", { name: "New Project" }).click();
  await page.getByRole("textbox", { name: "New Project" }).fill("Garden");
  await page.getByRole("textbox", { name: "New Project" }).press("Enter");
  await projects.getByRole("link", { name: "Garden", exact: true }).click();
  await Steps.pressMore(page, "Favorite");
  await expect(
    page
      .getByRole("navigation", { name: "Favorites" })
      .getByRole("link", { name: "Garden" }),
  ).toBeVisible();
  await Steps.pressMore(page, "Set as home");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Unfavorite", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Set as home" })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("status").filter({ hasText: "Synced" }),
  ).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/#\/project\//);
  await Steps.pressMore(page, "Archive");
  await expect(page.getByText("This project is archived.")).toBeVisible();
  await expect(
    projects.getByRole("link", { name: "Garden", exact: true }),
  ).toHaveCount(0);
  // It is out of the way, and still a press or two away.
  await page.getByRole("link", { name: "Manage" }).click();
  await page
    .getByRole("list", { name: "Archived Projects" })
    .getByRole("link", { name: "Garden" })
    .click();
  await page.getByRole("button", { name: "Unarchive" }).click();
  await expect(
    projects.getByRole("link", { name: "Garden", exact: true }),
  ).toBeVisible();
  await page.goto("/#/inbox");
  await page.getByRole("link", { name: /^Today/ }).click();
  await Steps.pressMore(page, "Set as home");
});

test("UX-18 the theme and its colors are the account's, on every device", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const root = page.locator("html");
  const icon = page.locator("link[rel='icon']");
  await expect(root).not.toHaveAttribute("data-theme", /.+/);
  await expect(icon).toHaveAttribute("href", /4a64f2/i);

  const other = await (await browser.newContext()).newPage();
  await Accounts.signIn(other);
  const look = await Steps.openSettings(page, "Appearance");
  await look.getByRole("radio", { name: "Dark" }).check();
  await look.getByText("Clear blue").click();
  await expect(look.getByRole("radio", { name: /Lake/ })).toBeChecked();
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(root).toHaveAttribute("data-palette", "lake");
  // The page, the logo, and the icon in the browser tab change together.
  await expect(page.locator(".brand path").first()).toHaveAttribute(
    "fill",
    "#76b6f7",
  );
  await expect(icon).toHaveAttribute("href", /76b6f7/i);
  await expect(page.locator("body")).toHaveCSS("color", "rgb(239, 241, 242)");
  await Steps.synced(page);

  await other.reload();
  const there = other.locator("html");
  await expect(there).toHaveAttribute("data-palette", "lake");
  await expect(there).toHaveAttribute("data-theme", "dark");
  await other.context().close();

  // The sign-in screen keeps it too, until someone else signs in.
  await page.reload();
  await expect(root).toHaveAttribute("data-palette", "lake");
  await look.getByText("Deep blue").click();
  await look.getByRole("radio", { name: "System" }).check();
  await expect(root).not.toHaveAttribute("data-theme", /.+/);
  await Steps.synced(page);
});

test("UX-48 names are offered while a task is typed, and a new project can be made there", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Orchard Walls");
  await page.goto("/#/inbox");
  const line = page.getByRole("textbox", { name: "Add Task" });
  const projects = page.getByRole("listbox", { name: "Projects" });

  await line.pressSequentially("Mend the gate #orch");
  await expect(
    projects.getByRole("option", { name: "Orchard Walls" }),
  ).toHaveAttribute("aria-selected", "true");
  await line.press("Enter");
  await expect(line).toHaveValue("Mend the gate #Orchard Walls ");
  await expect(projects).toHaveCount(0);
  await line.pressSequentially("tomorrow");
  await line.press("Enter");
  await expect(line).toHaveValue("");
  await page.getByRole("link", { name: "Orchard Walls" }).click();
  const task = page.locator("li.task", { hasText: "Mend the gate" });
  await expect(task).toContainText("Tomorrow");

  // A sub-task goes with its task, so it is not offered another place.
  await Steps.open(task);
  await page.getByRole("button", { name: "Add a sub-task" }).click();
  const sub = page.getByRole("textbox", { name: "New Sub-Task" });
  await sub.pressSequentially("Oil it #in");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await sub.clear();

  // Making a project while a task's line is edited leaves the edit alone.
  await Doings.editAsText(page);
  const whole = page.getByRole("textbox", { name: "Task Line" });
  await whole.fill("Mend the green gate #Ironwork");
  await page.getByRole("option", { name: "Create project “Ironwork”" }).click();
  await expect(whole).toHaveValue("Mend the green gate #Ironwork ");
  await whole.press("Enter");
  await expect(whole).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Project: Ironwork" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await page.goto("/#/inbox");

  // A name that is not there yet becomes a project without leaving the line.
  await line.pressSequentially("Order seeds #Greenhouse");
  await projects
    .getByRole("option", { name: "Create project “Greenhouse”" })
    .click();
  await expect(line).toHaveValue("Order seeds #Greenhouse ");
  await expect(line).toBeFocused();
  await line.pressSequentially("@garden");
  await line.press("Enter");
  await page.getByRole("link", { name: "Greenhouse" }).click();
  await expect(
    page.locator("li.task", { hasText: "Order seeds" }),
  ).toContainText("@garden");

  // A label made once is offered from then on; Escape leaves the text alone.
  await line.pressSequentially("Sharpen shears @gar");
  const labels = page.getByRole("listbox", { name: "Labels" });
  await expect(labels.getByRole("option", { name: "garden" })).toBeVisible();
  await line.press("Escape");
  await expect(labels).toHaveCount(0);
  await expect(line).toHaveValue("Sharpen shears @gar");
  await line.press("Backspace");
  await line.press("Tab");
  await expect(line).toHaveValue("Sharpen shears @garden ");
  await line.press("Enter");
  await Steps.synced(page);
});

test("UX-49 what can be typed is shown by the line, and Help explains the rest", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  const line = page.getByRole("textbox", { name: "Add Task" });
  await line.fill("Half a thought tomorrow");
  const fields = page.getByRole("group", { name: "New Task Details" });
  const keep = fields.getByRole("button", { name: "Keep “tomorrow” as Text" });
  await keep.click();
  for (const sign of ["p1", "fri 9am", "{fri}", "!30m", "@label"]) {
    await expect(fields).toContainText(sign);
  }
  await fields.getByRole("link", { name: "Typing Shortcuts" }).click();
  const help = page.getByRole("main", { name: "Help" });
  for (const part of ["Typing a Task", "Finding Tasks", "Keyboard Shortcuts"]) {
    await expect(help.getByRole("region", { name: part })).toBeVisible();
  }
  await help.getByRole("link", { name: "Keyboard Shortcuts" }).click();
  await expect(help.getByText("Add a task", { exact: true })).toBeInViewport();
  await expect(
    page.getByRole("complementary").getByText(/^v\d+\.\d+\.\d+$/),
  ).toBeVisible();
  await expect(help).toContainText(/Waymark \d+\.\d+\.\d+/);
  // What was being typed is still there afterwards.
  await page.getByRole("link", { name: "Inbox" }).first().click();
  await expect(line).toHaveValue("Half a thought tomorrow");
  await line.focus();
  await expect(fields).toBeVisible();
  await expect(keep).toHaveCount(0);
  await line.clear();
  await page.goBack();
  await help.getByRole("link", { name: "today | overdue" }).click();
  await expect(page.getByRole("main")).toContainText("today | overdue");
});

test("UX-54 tasks are added at the end of the list or section", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await Accounts.signIn(page);
  await Steps.newProject(page, "Tail End");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Later On");
  await page.getByRole("textbox", { name: "Add section" }).press("Enter");
  await Steps.capture(page, "First in line");
  await Steps.capture(page, "Second in line");
  const line = page.getByRole("textbox", { name: "Add Task", exact: true });
  const second = page.locator("li.task", { hasText: "Second in line" });
  const edge = (await second.boundingBox())?.y ?? 0;
  expect((await line.boundingBox())?.y).toBeGreaterThan(edge);

  await page.getByRole("button", { name: "Add Task to Later On" }).click();
  const inSection = page.getByRole("textbox", { name: "New Task in Later On" });
  await expect(inSection).toBeFocused();
  await inSection.fill("Not yet");
  await inSection.press("Enter");
  await expect(inSection).toHaveValue("");
  const section = page.getByRole("region", { name: "Later On" });
  await expect(section.getByText("Not yet")).toBeVisible();
  // A line left for Help is still there, in its section.
  await inSection.fill("Half a plan");
  await section.getByRole("link", { name: "Typing Shortcuts" }).click();
  await page.goBack();
  await expect(inSection).toHaveValue("Half a plan");
  await inSection.clear();
  // Several lines pasted into a section stay in it.
  await inSection.focus();
  await page.evaluate(async () =>
    navigator.clipboard.writeText("Pasted one\nPasted two"),
  );
  await page.keyboard.press("ControlOrMeta+v");
  await page.getByRole("button", { name: "Add 2 tasks" }).click();
  await expect(section.getByText("Pasted two")).toBeVisible();
  // Its line is empty and no longer in use, so it goes by itself.
  await expect(inSection).toHaveCount(0);

  // The button answers to Enter, like any button.
  await page.getByRole("button", { name: "Add Task to Later On" }).focus();
  await page.keyboard.press("Enter");
  await expect(inSection).toBeFocused();
  await inSection.press("Escape");

  // The first task of a list does not take the cursor away.
  await Steps.newProject(page, "Fresh Start");
  await line.focus();
  await page.keyboard.type("Opening move");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Next move");
  await expect(line).toHaveValue("Next move");
  await line.clear();
});

test("UX-55 a task can be added from any page without leaving it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/settings/appearance");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("q");
  const panel = page.getByRole("dialog", { name: "New Task" });
  const line = panel.getByRole("textbox", { name: "New Task" });
  await expect(line).toBeFocused();
  const project = panel.getByRole("button", { name: /^Project/ });
  await expect(project).toHaveText("Inbox");
  await expect(line).toHaveValue("#Inbox ");
  // Close is beside the line, in the corner where it is looked for.
  const corner = await panel
    .getByRole("button", { name: "Close" })
    .evaluate((button) => {
      const card = button.closest('[role="dialog"]') ?? button;
      const outer = card.getBoundingClientRect();
      const inner = button.getBoundingClientRect();
      return { top: inner.top - outer.top, end: outer.right - inner.right };
    });
  expect(corner.top).toBeLessThan(24);
  expect(corner.end).toBeLessThan(24);
  await line.fill("From settings p2");
  await line.press("ControlOrMeta+Enter");
  await expect(line).toHaveValue("#Inbox ");
  await line.fill("Half a wish");
  await line.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/settings\/appearance$/);
  await page.getByRole("button", { name: "New Task" }).click();
  await expect(line).toHaveValue("Half a wish");
  await line.press("Enter");
  await expect(panel).toHaveCount(0);

  // On a project's page, the project is what is meant.
  await Steps.newProject(page, "Near at Hand");
  await page.getByRole("button", { name: "New Task" }).click();
  await expect(project).toHaveText("Near at Hand");
  await line.pressSequentially("Right here");
  await line.press("Enter");
  await expect(
    page.locator("li.task", { hasText: "Right here" }),
  ).toBeVisible();
  await Steps.leftOver(page);
  await page.goto("/#/inbox");
  for (const title of ["From settings", "Half a wish"]) {
    await expect(page.locator("li.task", { hasText: title })).toBeVisible();
  }
});

test("UX-56 search finds tasks and opens them in place", async ({ page }) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Lantern Works");
  await Steps.capture(page, "Trim the copper wick");
  await page.goto("/#/settings/general");
  await page.getByRole("button", { name: "Search" }).click();
  const search = page.getByRole("dialog", { name: "Search" });
  await search.getByRole("textbox").fill("wick copper");
  const found = search.getByRole("button", { name: /Trim the copper wick/ });
  await expect(found).toContainText("Lantern Works");
  await page.keyboard.press("Enter");
  await expect(search).toHaveCount(0);
  await expect(
    page.getByRole("complementary", { name: "Task Details" }),
  ).toContainText("Trim the copper wick");
  await expect(page).toHaveURL(/settings\/general$/);
});

test("UX-57 an archived project shows its tasks, says where they are, and takes no new ones", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Old Orchard");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("North Rows");
  await page.getByRole("textbox", { name: "Add section" }).press("Enter");
  await Steps.capture(page, "Graft the last tree");
  await Steps.pressMore(page, "Archive");
  const task = page.locator("li.task", { hasText: "Graft the last tree" });
  await expect(task).toBeVisible();
  await expect(
    page.getByText("This project is archived. Its tasks show only here."),
  ).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Add Task" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Add Task to North Rows" }),
  ).toHaveCount(0);
  await Steps.blur(page);
  await page.keyboard.press("q");
  const panel = page.getByRole("dialog", { name: "New Task" });
  await expect(
    panel.getByRole("button", { name: "Project: Inbox" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // Nor can one be made from a task that is there, or on a calendar.
  await Steps.open(task);
  const details = page.getByRole("complementary", { name: "Task Details" });
  await expect(details.getByText("Sub-Tasks")).toBeVisible();
  await expect(
    details.getByRole("button", { name: "Add a sub-task" }),
  ).toHaveCount(0);
  await details.getByRole("button", { name: "More for This Task" }).click();
  await expect(
    details.getByRole("link", { name: "Audit trail" }),
  ).toBeVisible();
  await expect(details.getByRole("button", { name: "Duplicate" })).toHaveCount(
    0,
  );
  await expect(
    details.getByRole("button", { name: "Edit as text" }),
  ).toHaveCount(0);
  await details.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByLabel("Layout").selectOption({ label: "Calendar Month" });
  await page.keyboard.press("Escape");
  await expect(page.locator(".cal-day-name").first()).toBeDisabled();
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByLabel("Layout").selectOption({ label: "List" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Unarchive" }).click();
  await expect(page.getByRole("textbox", { name: "Add Task" })).toBeVisible();
});

test("UX-58 settings are one page, where dates and motion are the account's choice", async ({
  page,
}) => {
  await Accounts.signIn(page);
  // They are in the menu of the account, under one name.
  await page.getByRole("button", { name: Accounts.owner.name }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const parts = page.getByRole("navigation", { name: "Settings" });
  for (const name of [
    "General",
    "Appearance",
    "Notifications",
    "Security",
    "People",
    "Your Data",
    "Integrations",
  ]) {
    await parts.getByRole("link", { name }).click();
    await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  const general = await Steps.openSettings(page, "General");
  const format = general.getByLabel("Date Format");
  await format.selectOption("iso");
  await page.goto("/#/upcoming");
  await Steps.capture(page, "Write it the long way in 9 days");
  await expect(
    page.getByRole("heading", { name: /\d{4}-\d{2}-\d{2}/ }).first(),
  ).toBeVisible();
  await Steps.openSettings(page, "General");
  await format.selectOption({ label: "Custom" });
  const own = general.getByLabel("Your Format");
  await expect(own).toHaveValue("ddd yyyy-mm-dd");
  await own.fill("yyyy");
  await expect(general).toContainText("Add both a day and a month");
  await own.fill("yyyy-mm-dd (ddd)");
  await expect(general).toContainText("Looks like 2026-12-17 (Thurs).");
  await own.press("Enter");
  await page.goto("/#/upcoming");
  await expect(
    page
      .getByRole("heading", { name: /\d{4}-\d{2}-\d{2} \([A-Z][a-z]+\)/ })
      .first(),
  ).toBeVisible();
  await Steps.openSettings(page, "General");
  await format.selectOption({ label: "Thurs, Dec 17" });
  await expect(own).toHaveCount(0);

  const appearance = await Steps.openSettings(page, "Appearance");
  const speeds = appearance.getByRole("group", { name: "Animations" });
  await expect(speeds.getByLabel("Normal")).toBeChecked();
  await speeds.getByLabel("Off").check();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
  await speeds.getByLabel("Normal").check();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "on");
});

test("UX-131 animations go at the speed the account chose, on every device", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const other = await (await browser.newContext()).newPage();
  await Accounts.signIn(other);
  const appearance = await Steps.openSettings(page, "Appearance");
  const speeds = appearance.getByRole("group", { name: "Animations" });
  const opening = async (): Promise<string> =>
    page
      .locator(".view")
      .first()
      .evaluate((view) => getComputedStyle(view).animationDuration);
  for (const [speed, time] of [
    ["Slow", "0.18s"],
    ["Fast", "0.06s"],
    ["Fastest", "0.03s"],
  ] as const) {
    await speeds.getByLabel(speed, { exact: true }).check();
    await expect.poll(opening).toBe(time);
  }
  await Steps.synced(page);
  await page.reload();
  await expect(speeds.getByLabel("Fastest")).toBeChecked();
  await expect.poll(opening).toBe("0.03s");
  await Steps.synced(page);
  await other.reload();
  await expect(other.locator("html")).toHaveAttribute("data-motion", "fastest");
  await other.context().close();
});

test("UX-19 selected tasks change together and undo together", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  await Steps.capture(page, "Bulk one");
  await Steps.capture(page, "Bulk two");
  await Steps.capture(page, "Bulk three");
  const row = (title: string): Locator =>
    page.locator("li.task", { hasText: title });
  await row("Bulk one")
    .locator(".task-body")
    .click({ modifiers: ["Shift"] });
  // It covers the end of a long list, so the next one is pressed once it is there.
  const bar = page.getByRole("toolbar", { name: "Bulk Actions" });
  await expect(bar).toBeVisible();
  await row("Bulk two")
    .locator(".task-body")
    .click({ modifiers: ["Shift"] });
  await expect(bar.getByRole("status")).toHaveText("2 Selected");
  await bar.getByRole("button", { name: "Edit" }).click();
  await bar.getByRole("button", { name: "Priority…" }).click();
  await bar.getByRole("button", { name: "Priority 1" }).click();
  await expect(bar).toHaveCount(0);
  await expect(row("Bulk one")).toHaveClass(/prio-1/);
  await expect(row("Bulk two")).toHaveClass(/prio-1/);
  await expect(row("Bulk three")).toHaveClass(/prio-4/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row("Bulk one")).toHaveClass(/prio-4/);
  await expect(row("Bulk two")).toHaveClass(/prio-4/);
  await Steps.blur(page);
  await row("Bulk three")
    .locator(".task-body")
    .click({ modifiers: ["Shift"] });
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("x");
  await expect(bar.getByRole("status")).toHaveText("2 Selected");
  await page.keyboard.press("e");
  await expect(row("Bulk two")).toHaveCount(0);
  await expect(row("Bulk three")).toHaveCount(0);
  await expect(row("Bulk one")).toHaveCount(1);

  // Everything in the list, then nothing.
  await row("Bulk one")
    .locator(".task-body")
    .click({ modifiers: ["Shift"] });
  await bar.getByRole("button", { name: "Select All" }).click();
  const all = await page.locator(".view li.task").count();
  await expect(bar.getByRole("status")).toHaveText(`${String(all)} Selected`);
  await bar.getByRole("button", { name: "Clear Selection" }).click();
  await expect(bar).toHaveCount(0);
  await expect(page.locator("li.task.marked")).toHaveCount(0);
});

test("UX-20 a list can be written and edited as plain text", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  const capture = page.getByRole("textbox", { name: "Add Task" });
  await capture.focus();
  await page.evaluate(async () =>
    navigator.clipboard.writeText("Text trip p2\n  Text socks\nText taxi"),
  );
  await page.keyboard.press("ControlOrMeta+v");
  const dialog = page.getByRole("region", { name: "Add Tasks from Text" });
  await dialog.getByRole("button", { name: "Add 3 tasks" }).click();
  const row = (title: string): Locator =>
    page.locator("li.task", { hasText: title });
  await expect(row("Text trip")).toHaveClass(/prio-2/);
  await expect(row("Text socks")).toHaveClass(/branch/);
  await Steps.pressMore(page, "Edit as text");
  const editor = page
    .getByRole("region", { name: "Edit Inbox as Text" })
    .getByRole("textbox", { name: "List as Text" });
  const text = await editor.inputValue();
  const lines =
    /\[\d+\] Text trip p2\n {2}\[\d+\] Text socks\n\[\d+\] Text taxi/;
  const [before = ""] = lines.exec(text) ?? [];
  const [trip = "", socks = "", taxi = ""] = before.split("\n");
  expect(taxi).not.toBe("");
  // Its number says which task a line is, wherever it goes and whatever it says.
  await editor.fill(
    text.replace(
      before,
      `${taxi.replace("Text taxi", "Text cab: tomorrow")}\n  > By the **station**\n${trip}`,
    ),
  );
  const review = page.getByRole("list", { name: "Changes" });
  await expect(review.getByRole("listitem")).toHaveCount(3);
  await expect(review).toContainText("Text socks");
  await editor.press("ControlOrMeta+Enter");
  await expect(row("Text socks")).toHaveCount(0);
  await expect(row("Text taxi")).toHaveCount(0);
  await expect(row("Text cab:")).toContainText("Tomorrow");
  await expect(row("Text cab:")).toContainText("By the station");
  const titles = await page.locator(".view .task-title").allTextContents();
  expect(titles.indexOf("Text cab:")).toBe(titles.indexOf("Text trip") - 1);

  // What cannot be read is named, and nothing is saved until it is right.
  await Steps.pressMore(page, "Edit as text");
  await editor.fill(`${socks.trim()}\n##`);
  await expect(page.getByRole("list", { name: "Problems" })).toContainText(
    "Line 2: This section has no name.",
  );
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("UX-21 tasks move by dragging, on a list or a board, and by keyboard", async ({
  page,
}) => {
  await Accounts.signIn(page);
  const projects = page.getByRole("navigation", { name: "Projects" });
  await projects.getByRole("button", { name: "New Project" }).click();
  await page.getByRole("textbox", { name: "New Project" }).fill("Moves");
  await page.getByRole("textbox", { name: "New Project" }).press("Enter");
  await projects.getByRole("link", { name: "Moves", exact: true }).click();
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Later");
  await page.getByRole("textbox", { name: "Add section" }).press("Enter");
  await Steps.capture(page, "Move one");
  await Steps.capture(page, "Move two");
  const titles = page.locator("li.task .task-title");
  const body = (title: string): Locator =>
    page.locator("li.task", { hasText: title }).locator(".task-body");
  await body("Move two").dragTo(body("Move one"), {
    targetPosition: { x: 20, y: 4 },
  });
  await expect(titles).toHaveText(["Move two", "Move one"]);
  await Steps.blur(page);
  await body("Move one").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+ArrowUp");
  await expect(titles).toHaveText(["Move one", "Move two"]);
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page
    .getByRole("group", { name: "Display Options" })
    .getByLabel("Layout")
    .selectOption("board");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const later = page.getByRole("region", { name: "Later" });
  await expect(later).toHaveClass(/column/);
  // Columns stand side by side.
  const first = await page.locator(".column").first().boundingBox();
  const second = await later.boundingBox();
  expect(second?.y).toBe(first?.y);
  expect(second?.x).toBeGreaterThan(first?.x ?? Number.POSITIVE_INFINITY);
  await body("Move two").dragTo(later);
  await expect(later.locator("li.task")).toHaveText(/Move two/);
});

/** A one-pixel PNG, for attaching a picture. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("UX-22 comments carry notes and files, and search finds them", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  await Steps.capture(page, "Fix the gate");
  await Steps.open(page.locator("li.task", { hasText: "Fix the gate" }));
  const panel = page.getByRole("complementary", { name: "Task Details" });
  const comments = panel.getByRole("region", { name: "Comments" });
  await comments
    .getByRole("textbox", { name: "Add Comment" })
    .fill("Hinge is bent; see photo");
  await comments.locator('input[type="file"]').setInputFiles({
    name: "hinge.png",
    mimeType: "image/png",
    buffer: PIXEL,
  });
  await expect(
    comments.getByRole("list", { name: "Files to Attach" }),
  ).toContainText("hinge.png");
  await comments.getByRole("button", { name: "Comment", exact: true }).click();
  const list = comments.locator(".comment-list");
  await expect(list).toContainText("Hinge is bent; see photo");
  const picture = list.getByRole("img", { name: "hinge.png" });
  await expect(picture).toBeVisible();
  await expect
    .poll(async () =>
      picture.evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1);
  await expect(
    page.locator("li.task", { hasText: "Fix the gate" }),
  ).toContainText("1 Comment");
  await list.getByRole("button", { name: "Edit" }).click();
  const edit = list.getByRole("textbox", { name: "Edit Comment" });
  await edit.fill("Hinge and latch are bent");
  await edit.press("Control+Enter");
  await expect(list).toContainText("Hinge and latch are bent");
  await page.goto(`/#/query/${encodeURIComponent("search: latch")}`);
  await expect(page.locator("li.task .task-title")).toHaveText([
    "Fix the gate",
  ]);
});

test("UX-82 a project has a description, and Ctrl Enter saves a box of text", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Pear Walk");
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: "Comments" })).toHaveCount(0);
  const about = main.getByRole("textbox", { name: "Description" });
  await about.fill("Eight pear trees");
  await about.press("Enter");
  await page.keyboard.type("and a quince");
  await about.press("Control+Enter");
  await expect(about).not.toBeFocused();
  await Steps.synced(page);
  await page.reload();
  await expect(about).toHaveValue("Eight pear trees\nand a quince");
  // Going elsewhere takes the field away before it loses the focus.
  await page.goto("/#/today");
  await page.goBack();
  await about.fill("Nine pear trees");
  await page.goForward();
  await expect(
    page.getByRole("heading", { level: 1, name: "Today" }),
  ).toBeVisible();
  await Steps.synced(page);
  await page.goBack();
  await expect(about).toHaveValue("Nine pear trees");

  await Steps.capture(page, "Prune the pears");
  await Steps.open(page.locator("li.task"));
  const panel = page.getByRole("complementary", { name: "Task Details" });
  const notes = panel.getByRole("textbox", { name: "Description" });
  await notes.fill("Before the buds open");
  await notes.press("Control+Enter");
  await expect(notes).not.toBeFocused();
  await expect(page.locator("li.task .task-description")).toHaveText(
    "Before the buds open",
  );
});

test("UX-84 Tab goes from a new task to its description", async ({ page }) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Letterbox");
  const line = page.getByRole("textbox", { name: "Add Task" });
  const about = page.getByRole("textbox", { name: "New Description" });
  await expect(about).toHaveCount(0);
  await line.fill("Post the parcel p2");
  await line.press("Tab");
  await expect(about).toBeFocused();
  await page.keyboard.type("Weigh it first");
  await page.keyboard.press("Control+Enter");
  const row = (title: string): Locator =>
    page.locator("li.task", { hasText: title });
  await expect(row("Post the parcel")).toContainText("Weigh it first");
  await expect(line).toHaveValue("");
  await expect(line).toBeFocused();
  await expect(about).toHaveCount(0);

  // What is written waits with the line, and a button adds it for a finger.
  await line.fill("Buy stamps");
  await about.fill("Two sheets");
  await page.goto("/#/today");
  await page.goBack();
  await expect(about).toHaveValue("Two sheets");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(row("Buy stamps")).toContainText("Two sheets");

  // So does a sub-task, which is only a line, while other tasks are looked at.
  await Steps.open(row("Buy stamps"));
  await page.getByRole("button", { name: "Add a sub-task" }).click();
  await page.keyboard.type("Find the shop");
  await expect(about).toHaveCount(0);
  await Steps.open(row("Post the parcel"));
  const subTask = page.getByRole("textbox", { name: "New Sub-Task" });
  await expect(subTask).toHaveCount(0);
  await Steps.open(row("Buy stamps"));
  await expect(subTask).toHaveValue("Find the shop");
  await subTask.press("Enter");
  await expect(row("Find the shop")).not.toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await Steps.blur(page);
  await page.keyboard.press("q");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  // Here it shows from the start, so nothing moves once something is typed.
  await expect(about).toBeVisible();
  await page.keyboard.type("Thank the neighbor");
  await page.keyboard.press("Tab");
  await page.keyboard.type("For the ladder");
  await page.keyboard.press("Control+Enter");
  await expect(dialog).toHaveCount(0);
  await expect(row("Thank the neighbor")).toContainText("For the ladder");
});

test("UX-23 a reminder written in the task line alerts, snoozes, and waits in the list", async ({
  page,
}) => {
  // The reminder goes off on the next whole minute, checked by the real server.
  test.setTimeout(120_000);
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  const next = new Date(Date.now() + 70_000);
  const time = `${String(next.getHours()).padStart(2, "0")}:${String(next.getMinutes()).padStart(2, "0")}`;
  const input = page.getByRole("textbox", { name: "Add Task" });
  await input.fill(`Check the oven !${time}`);
  await expect(
    page.getByRole("button", { name: `Keep “!${time}” as Text` }),
  ).toBeVisible();
  await input.press("Enter");
  await expect(
    page.locator("li.task", { hasText: "Check the oven" }),
  ).toContainText("1 Reminder");
  const alert = page.getByRole("alert").filter({ hasText: "Reminder" });
  await expect(alert).toContainText("Check the oven", { timeout: 100_000 });
  const bell = page.getByRole("link", { name: "Notifications, 1 unread" });
  await expect(bell).toBeVisible();
  await alert.getByRole("button", { name: "Snooze 10 Minutes" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByText(/^Snoozed until/)).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(alert).toBeVisible();
  await Finger.swipe(page, alert.getByRole("strong"), 150);
  await expect(alert).toHaveCount(0);
  await expect(bell).toHaveCount(0);
  await page.getByRole("link", { name: "Notifications" }).click();
  const list = page.getByRole("main", { name: "Notifications" });
  await list.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(list).toContainText("Completed");
  await expect(
    list.getByRole("button", { name: "Mark All as Read" }),
  ).toHaveCount(0);
});

test("UX-24 reminders can reach this device while Waymark is closed", async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(["notifications"]);
  await page.addInitScript(Doings.fakePushManager);
  const cdp = await context.newCDPSession(page);
  const registered = new Promise<string>((resolve) => {
    cdp.on("ServiceWorker.workerRegistrationUpdated", (event) => {
      const [first] = event.registrations;
      if (first !== undefined) {
        resolve(first.registrationId);
      }
    });
  });
  await cdp.send("ServiceWorker.enable");
  await Accounts.signIn(page);
  await page.waitForFunction(async () => {
    const { active } = await navigator.serviceWorker.ready;
    return active?.state === "activated";
  });
  await Steps.openSettings(page, "Notifications");
  const device = page.getByRole("group", { name: "This Device" });
  await device.getByRole("button", { name: "Turn On Notifications" }).click();
  await expect(device).toContainText("even when Waymark is closed");
  await expect(
    device.getByRole("button", { name: "Send a Test" }),
  ).toBeVisible();

  const registrationId = await registered;
  const push = async (message: object): Promise<unknown> =>
    cdp.send("ServiceWorker.deliverPushMessage", {
      origin: baseURL ?? "",
      registrationId,
      data: JSON.stringify(message),
    });
  const shown = async (): Promise<string[]> =>
    page.evaluate(async () => {
      const worker = await navigator.serviceWorker.ready;
      return (await worker.getNotifications()).map((note) => note.title);
    });
  // A push sent while the worker starts can get lost; the tag keeps a second one from adding up.
  await expect(async () => {
    await push({ title: "It Works", body: "", taskId: null, tag: "test" });
    await expect.poll(shown, { timeout: 2_000 }).toEqual(["It Works"]);
  }).toPass();

  await device.getByRole("button", { name: "Turn Off" }).click();
  await expect(
    device.getByRole("button", { name: "Turn On Notifications" }),
  ).toBeVisible();
});

test("UX-25 a daily plan and email can be turned on and tried", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.openSettings(page, "Notifications");
  await page.getByLabel("Daily Plan").selectOption("8am");
  const email = page.getByRole("group", { name: "Email" });
  await email.getByRole("button", { name: "Set Address" }).click();
  const input = email.getByRole("textbox", { name: "Set Address" });
  await input.fill("nobody");
  await input.press("Enter");
  await expect(
    page.getByText('"nobody" is not an email address.'),
  ).toBeVisible();
  await email.getByRole("button", { name: "Set Address" }).click();
  await input.fill("sam@example.com");
  await input.press("Enter");
  await Steps.synced(page);
  await email.getByRole("button", { name: "Send a Test" }).click();
  await expect(page.getByText("Sent a test to sam@example.com.")).toBeVisible();
  await page.reload();
  await Steps.synced(page);
  await Steps.openSettings(page, "Notifications");
  await expect(page.getByLabel("Daily Plan")).toHaveValue("08:00");
  await email.getByRole("button", { name: "Turn Off" }).click();
  await expect(
    email.getByRole("button", { name: "Set Address" }),
  ).toBeVisible();
});

test("UX-26 a view can be a calendar where tasks are planned by dragging", async ({
  page,
}) => {
  await Accounts.signIn(page);
  const projects = page.getByRole("navigation", { name: "Projects" });
  await projects.getByRole("button", { name: "New Project" }).click();
  await page.getByRole("textbox", { name: "New Project" }).fill("Planner");
  await page.getByRole("textbox", { name: "New Project" }).press("Enter");
  await projects.getByRole("link", { name: "Planner", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Planner" }),
  ).toBeVisible();
  await Steps.capture(page, "Write report");
  const layout = async (name: string): Promise<void> => {
    await page.getByRole("button", { name: "Display", exact: true }).click();
    await page
      .getByRole("group", { name: "Display Options" })
      .getByLabel("Layout")
      .selectOption(name);
    await page.getByRole("button", { name: "Display", exact: true }).click();
  };
  await layout("Calendar Day");
  const tray = page.getByRole("region", { name: "Unscheduled" });
  const report = page.getByRole("button", { name: /Write report/ }).last();
  await expect(tray).toContainText("Write report");

  const ten = page.getByRole("button", { name: /^Add Task on .* at 10am$/ });
  await report.dragTo(ten, {
    sourcePosition: { x: 10, y: 1 },
    targetPosition: { x: 20, y: 2 },
  });
  const block = page.locator(".cal-block", { hasText: "Write report" });
  await expect(block).toContainText("10am");
  await expect(tray).not.toContainText("Write report");

  const edge = await block.locator(".cal-resize").boundingBox();
  if (edge === null) {
    throw new Error("The block has no edge to drag");
  }
  await page.mouse.move(edge.x + 20, edge.y + 3);
  await page.mouse.down();
  await page.mouse.move(edge.x + 20, edge.y + 3 + 48, { steps: 4 });
  await page.mouse.up();
  await block.getByRole("button", { name: /Write report/ }).click();
  await Doings.editAsText(page);
  await expect(page.getByRole("textbox", { name: "Task Line" })).toHaveValue(
    /10am.*1h30m|1h30m.*10am/,
  );
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^Add Task on .* at 1pm$/ }).click();
  const add = page.getByRole("textbox", { name: /^New Task on .* at 1pm$/ });
  await expect(
    page.getByRole("group", { name: "New Task Details" }),
  ).toContainText("Today 1pm");
  await add.fill("Lunch walk");
  await add.press("Enter");
  await expect(
    page.locator(".cal-block", { hasText: "Lunch walk" }),
  ).toContainText("1pm");
  // What was added is not there for the next slot; what was left is.
  await page.getByRole("button", { name: /^Add Task on .* at 3pm$/ }).click();
  const later = page.getByRole("textbox", { name: /^New Task on .* at 3pm$/ });
  await expect(later).toHaveValue("");
  await later.press("Escape");

  await layout("Calendar Month");
  await expect(page.locator(".cal-cell.today")).toContainText("Write report");
  // The next month's page can start with the last days of this month, today among them;
  // the page after it never does.
  const month = page.locator(".cal-pages").getByRole("heading", { level: 2 });
  const thisMonth = await month.innerText();
  await page.getByRole("button", { name: "Later", exact: true }).click();
  await expect(month).not.toHaveText(thisMonth);
  await page.getByRole("button", { name: "Later", exact: true }).click();
  await expect(page.locator(".cal-cell.today")).toHaveCount(0);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(month).toHaveText(thisMonth);
  // Late in the month, today is in the lowest rows: a tall window shows it and the tray at once.
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page
    .locator(".cal-cell.today")
    .getByRole("button", { name: /Write report/ })
    .last()
    .dragTo(tray);
  await expect(tray).toContainText("Write report");
});

test("UX-27 a view can be a table with chosen columns that sort it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  const projects = page.getByRole("navigation", { name: "Projects" });
  await projects.getByRole("button", { name: "New Project" }).click();
  await page.getByRole("textbox", { name: "New Project" }).fill("Ledger");
  await page.getByRole("textbox", { name: "New Project" }).press("Enter");
  await projects.getByRole("link", { name: "Ledger", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Ledger" }),
  ).toBeVisible();
  await Steps.capture(page, "Beta p1 for 45m");
  await Steps.capture(page, "Alpha p3");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const options = page.getByRole("group", { name: "Display Options" });
  await options.getByLabel("Layout").selectOption("Table");
  await options.getByRole("checkbox", { name: "Duration" }).check();
  await options.getByRole("checkbox", { name: "Project" }).uncheck();
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const table = page.getByRole("table", { name: "Ledger" });
  await expect(table.getByRole("columnheader")).toHaveText([
    "Task",
    "Date",
    "Priority",
    "Duration",
    "Labels",
  ]);
  await expect(table.getByRole("row", { name: /Beta/ })).toContainText("45m");
  const titles = table.locator(".table-title");
  await expect(titles).toHaveText(["Beta", "Alpha"]);
  await table.getByRole("button", { name: "Task", exact: true }).click();
  await expect(titles).toHaveText(["Alpha", "Beta"]);
  await table.getByRole("button", { name: "Task", exact: true }).click();
  await expect(titles).toHaveText(["Beta", "Alpha"]);
  await Steps.open(table.getByRole("rowheader").first());
  await expect(
    page.getByRole("complementary").getByRole("textbox").first(),
  ).toHaveValue(/Beta/);
});

test("UX-28 another calendar app can read dated tasks through a secret link", async ({
  page,
  request,
}) => {
  await Accounts.signIn(page);
  await Steps.capture(page, "Feed the cat tomorrow 6pm");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const layout = page
    .getByRole("group", { name: "Display Options" })
    .getByLabel("Layout");
  await layout.selectOption("Calendar Day");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await Steps.synced(page);
  await page.getByText("Calendar Feed").click();
  await page.getByRole("button", { name: "Create Link" }).click();
  const link = await page.getByRole("textbox", { name: "Link" }).inputValue();
  expect(await (await request.get(link)).text()).toContain(
    "SUMMARY:Feed the cat",
  );
  await page.getByRole("button", { name: "Turn Off" }).click();
  await expect(page.getByRole("button", { name: "Create Link" })).toBeVisible();
  expect((await request.get(link)).status()).toBe(404);
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await layout.selectOption("List");
});

test("UX-29 the owner invites people by link and can remove them", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const people = await Steps.openSettings(page, "People");
  await people.getByRole("button", { name: "Create Invite Link" }).click();
  const link = await people
    .getByRole("textbox", { name: "Invite Link" })
    .inputValue();

  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(link);
  await expect(
    guest.getByRole("heading", { name: "Join Waymark" }),
  ).toBeVisible();
  await guest.getByLabel("Name").fill("Robin");
  await guest.getByLabel("Password").fill("robin garden whistle");
  await guest.getByRole("button", { name: "Create Account" }).click();
  await Steps.synced(guest);
  await expect(guest.getByText("Nothing planned for today.")).toBeVisible();
  await Steps.capture(guest, "Robin only");
  await Steps.synced(guest);

  await page.goto("/#/inbox");
  await expect(page.getByText("Robin only")).toHaveCount(0);
  await Steps.openSettings(page, "People");
  await page.reload();
  const remove = people.getByRole("button", { name: "Remove Robin" });
  // As after a quarter of an hour: giving no password removes nobody.
  await page.route(
    "**/api/people/remove",
    async (route) =>
      route.fulfill({
        status: 403,
        json: { error: { code: "confirmPassword", message: "" } },
      }),
    { times: 1 },
  );
  await remove.click();
  await Steps.confirm(page, "Remove", "Robin");
  const ask = people.getByRole("form", { name: "Confirm Password" });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toHaveCount(0);
  await expect(people.getByRole("alert")).toHaveCount(0);
  await remove.click();
  await Steps.confirm(page, "Remove", "Robin");
  await expect(people.getByRole("listitem")).toHaveCount(1);
  await guest.reload();
  await expect(guest.getByRole("button", { name: "Sign In" })).toBeVisible();
  await context.close();
});

test("UX-30 a project can be shared with a role, and left again", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Sky");

  await Steps.newProject(page, "Trip");
  await Steps.capture(page, "Book the ferry");
  await Steps.synced(page);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("group", { name: "Share Trip" });
  await share.getByLabel("Role", { exact: true }).selectOption("Can View");
  await share.getByRole("button", { name: "Add", exact: true }).click();
  await expect(share.getByRole("listitem")).toHaveCount(2);

  await guest.reload();
  await guest.getByRole("link", { name: "Trip", exact: true }).click();
  const ferry = guest.locator("li.task", { hasText: "Book the ferry" });
  await expect(ferry).toBeVisible();
  await expect(
    guest.getByText("You can view this project but not edit it."),
  ).toBeVisible();
  await expect(guest.getByRole("textbox", { name: "Add Task" })).toHaveCount(0);
  await ferry.getByRole("checkbox").click();
  await expect(
    guest.getByText("You can view what is shared here, but not change it"),
  ).toBeVisible();

  await share.getByLabel("Role of Sky").selectOption("Can Edit");
  await expect(share.getByLabel("Role of Sky")).toHaveValue("editor");
  await page.keyboard.press("Escape");
  await guest.reload();
  await expect(ferry).toBeVisible();
  await Steps.capture(guest, "Pack light");
  await Steps.synced(guest);
  await page.reload();
  await expect(
    page.locator("li.task", { hasText: "Pack light" }),
  ).toBeVisible();

  await guest.getByRole("button", { name: "Shared by 2" }).click();
  await guest.getByRole("button", { name: "Leave Project" }).click();
  await expect(
    guest.getByRole("link", { name: "Trip", exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Share", exact: true }),
  ).toBeVisible();
  await context.close();
});

test("UX-31 a task can be given to someone, and shows in their Today", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Rowan");
  await Steps.newProject(page, "Harvest");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("group", { name: "Share Harvest" });
  await share.getByLabel("Person").selectOption("Rowan");
  await share.getByRole("button", { name: "Add", exact: true }).click();
  await expect(share.getByRole("listitem")).toHaveCount(2);
  await page.keyboard.press("Escape");

  await Steps.capture(page, "Pick the pears today +Rowan");
  const pears = page.locator("li.task", { hasText: "Pick the pears" });
  await expect(pears.locator(".assignee")).toHaveText("Assignee Rowan");
  await Steps.synced(page);
  await page.getByRole("link", { name: "Today" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Today" }),
  ).toBeVisible();
  await expect(pears).toHaveCount(0);

  await guest.reload();
  await guest.getByRole("link", { name: "Today" }).click();
  const theirs = guest.locator("li.task", { hasText: "Pick the pears" });
  await expect(theirs).toBeVisible();
  await Steps.open(theirs);
  await Steps.choose(
    guest.getByRole("complementary", { name: "Task Details" }),
    "Assignee",
    "Anyone",
  );
  await expect(theirs.locator(".assignee")).toHaveCount(0);
  await Steps.synced(guest);
  await page.reload();
  await expect(pears).toBeVisible();
  await context.close();
});

test("UX-160 someone can be added and given tasks before they join", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Plumgarth");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("group", { name: "Share Plumgarth" });
  await share.getByLabel("Role", { exact: true }).selectOption("Can Comment");
  await share.getByRole("button", { name: "Add Someone New" }).click();
  await share.getByRole("textbox", { name: "Name" }).fill("Tamsin");
  await page.keyboard.press("Enter");
  await expect(share.getByRole("listitem")).toHaveCount(2);
  await expect(share.getByLabel("Role of Tamsin")).toHaveValue("commenter");
  await page.keyboard.press("Escape");
  await Steps.capture(page, "Prune the plums today +Tamsin");
  const plums = page.locator("li.task", { hasText: "Prune the plums" });
  await expect(plums.locator(".assignee")).toHaveText("Assignee Tamsin");
  await Steps.synced(page);

  const people = await Steps.openSettings(page, "People");
  await people.getByRole("button", { name: "Add Someone" }).click();
  await people.getByRole("textbox", { name: "Name" }).fill("tamsin");
  await page.keyboard.press("Enter");
  await expect(people.getByRole("alert")).toContainText("already on this");
  const row = people.getByRole("listitem").filter({ hasText: "Tamsin" });
  await expect(row).toContainText("Not here yet");
  const make = row.getByRole("button", {
    name: "Create Invite Link for Tamsin",
  });
  const shown = people.getByRole("textbox", { name: "Invite Link for Tamsin" });
  await make.click();
  const ended = await shown.inputValue();
  await make.click();
  await expect(shown).not.toHaveValue(ended);
  const link = await shown.inputValue();

  const context = await browser.newContext();
  const guest = await context.newPage();
  await guest.goto(ended);
  await expect(guest.getByRole("alert")).toContainText("ask for a new one");
  await expect(guest.getByLabel("Name")).toHaveCount(0);
  // In the same tab, where only the part after the # changes.
  await guest.goto(link);
  await expect(guest.getByLabel("Name")).toHaveValue("Tamsin");
  await expect(guest.getByLabel("Name")).not.toBeEditable();
  await guest.getByLabel("Password").fill(Accounts.guestPassword);
  await guest.getByRole("button", { name: "Create Account" }).click();
  await Steps.synced(guest);
  await guest.getByRole("link", { name: "Today" }).click();
  await expect(
    guest.locator("li.task", { hasText: "Prune the plums" }),
  ).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("Not here yet");
  await context.close();
});

test("UX-32 people hear when they are mentioned or given a task, and can react", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Linden");
  await Steps.newProject(page, "Orchard");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("group", { name: "Share Orchard" });
  await share.getByLabel("Person").selectOption("Linden");
  await share.getByRole("button", { name: "Add", exact: true }).click();
  await expect(share.getByRole("listitem")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await Steps.capture(page, "Prune the apple tree +Linden");
  await Steps.open(
    page.locator("li.task", { hasText: "Prune the apple tree" }),
  );
  const panel = page.locator(".comments").last();
  await panel.getByRole("button", { name: "+Linden" }).click();
  await panel.getByLabel("Add Comment").pressSequentially("is Friday fine?");
  await panel.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(panel.locator(".mention")).toHaveText("+Linden");
  await Steps.synced(page);

  await guest.reload();
  await guest.getByRole("link", { name: /^Notifications/ }).click();
  const list = guest.getByRole("main", { name: "Notifications" });
  await expect(list).toContainText("gave you this task");
  await expect(list).toContainText("shared this project with you");
  await list
    .getByRole("listitem")
    .filter({ hasText: "mentioned you: +Linden is Friday fine?" })
    .getByRole("button", { name: "Prune the apple tree" })
    .click();
  const theirs = guest.locator(".comments").last();
  await theirs.getByRole("button", { name: "React", exact: true }).click();
  await theirs.getByRole("button", { name: "React with Thumbs Up" }).click();
  await expect(
    theirs.getByRole("button", { name: "Thumbs Up: Linden" }),
  ).toHaveAttribute("aria-pressed", "true");
  await Steps.synced(guest);
  await page.reload();
  await Steps.open(
    page.locator("li.task", { hasText: "Prune the apple tree" }),
  );
  await expect(
    page.getByRole("button", { name: "Thumbs Up: Linden" }),
  ).toHaveText("👍 1");
  await context.close();
});

test("UX-33 a team shares its projects, folders, and labels with everyone in it", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Juniper");
  const people = await Steps.openSettings(page, "People");
  await people.getByRole("button", { name: "New Team" }).click();
  await people.getByRole("textbox", { name: "New Team" }).fill("Crew");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Crew" }),
  ).toBeVisible();

  const add = async (button: string, text: string): Promise<void> => {
    await Steps.pressMore(page, button);
    await page.getByRole("textbox", { name: button }).fill(text);
    await page.keyboard.press("Enter");
  };
  await add("Add folder", "Signposts");
  await add("Add project", "North Trail");
  const crew = page.getByRole("navigation", { name: "Crew" });
  await crew.getByRole("link", { name: "North Trail" }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page
    .getByLabel("Place", { exact: true })
    .selectOption("Crew / Signposts");
  await Steps.capture(page, "Paint the arrows @weatherproof");
  await page.goto("/#/manage/labels");
  await page.getByRole("link", { name: "@weatherproof" }).first().click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByLabel("Team", { exact: true }).selectOption("Crew");
  await expect(crew.getByRole("link", { name: "@weatherproof" })).toBeVisible();
  // Manage has the team's places too.
  await page.goto("/#/manage");
  await page
    .getByRole("navigation", { name: "Lists" })
    .getByRole("link", { name: "Crew" })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Crew" })
      .getByRole("link", { name: "@weatherproof" }),
  ).toBeVisible();

  await crew.getByRole("link", { name: "Crew", exact: true }).click();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("group", { name: "Share Crew" });
  await share.getByLabel("Person").selectOption("Juniper");
  await share.getByRole("button", { name: "Add", exact: true }).click();
  await expect(share.getByRole("listitem")).toHaveCount(2);
  await page.keyboard.press("Escape");

  await guest.reload();
  const theirs = guest.getByRole("navigation", { name: "Crew" });
  await expect(
    theirs.getByRole("link", { name: "@weatherproof" }),
  ).toBeVisible();
  await expect(theirs.getByRole("button", { name: "Signposts" })).toBeVisible();
  await theirs.getByRole("link", { name: "North Trail" }).click();
  await expect(
    guest.locator("li.task", { hasText: "Paint the arrows" }),
  ).toBeVisible();
  await guest.getByRole("button", { name: "More", exact: true }).click();
  await expect(guest.getByLabel("Place").getByRole("option")).toHaveText([
    "Crew",
    "Crew / Signposts",
  ]);
  await guest.keyboard.press("Escape");
  await Steps.capture(guest, "Buy varnish");
  await Steps.synced(guest);
  await page.reload();
  await expect(
    page.locator("li.task", { hasText: "Buy varnish" }),
  ).toBeVisible();

  await theirs.getByRole("link", { name: "Crew", exact: true }).click();
  await guest.getByRole("button", { name: "Shared by 2" }).click();
  await guest.getByRole("button", { name: "Leave Team" }).click();
  await expect(theirs).toHaveCount(0);
  await context.close();
});

test("UX-34 the audit trail shows who did what, where, and when", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await Accounts.signIn(page);
  await Steps.newProject(page, "Logbook");
  await Steps.capture(page, "Sharpen the axe");
  await page
    .locator("li.task", { hasText: "Sharpen the axe" })
    .getByRole("checkbox")
    .click();
  await Steps.synced(page);
  await Steps.pressMore(page, "Audit trail");
  await expect(
    page.getByRole("heading", { level: 1, name: "Audit trail of Logbook" }),
  ).toBeVisible();
  const lines = page.locator(".history li");
  await expect(lines).toHaveText([
    /You completed Sharpen the axe/,
    /You added Sharpen the axe/,
    /You added Logbook/,
  ]);
  await page.getByRole("button", { name: "Copy as Markdown" }).click();
  await expect
    .poll(async () => page.evaluate(async () => navigator.clipboard.readText()))
    .toContain("You completed **Sharpen the axe**");

  await page.getByLabel("Kind", { exact: true }).selectOption("Completed");
  await expect(lines).toHaveCount(1);
  await lines.getByRole("button", { name: "Sharpen the axe" }).click();
  await page.getByRole("button", { name: "More for This Task" }).click();
  await page
    .getByRole("group", { name: "More", exact: true })
    .getByRole("link", { name: "Audit trail" })
    .click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Audit trail of Sharpen the axe",
    }),
  ).toBeVisible();
  await expect(lines).toHaveCount(2);
  // Everything there is of this one task, so there is nothing to choose.
  await expect(page.getByRole("main").getByRole("combobox")).toHaveCount(0);

  await page.goto("/#/history");
  await expect(page.getByLabel("Kind", { exact: true })).toBeVisible();
  await context.setOffline(true);
  await page
    .getByRole("main")
    .getByLabel("Project", { exact: true })
    .selectOption("Logbook");
  await expect(page.getByRole("alert")).toContainText(
    "The audit trail comes from the server",
  );
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try Again" }).click();
  // The kind chosen before still holds for a list of many.
  await expect(lines).toHaveText([/You completed Sharpen the axe/]);
});

test("UX-35 progress stays hidden until it is turned on, then counts what was finished", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/manage/library");
  const kept = page
    .getByRole("region", { name: "Library" })
    .getByRole("checkbox", { name: "Show in Sidebar" });
  await kept.check();
  await Steps.library(page, "Audit trail");
  const nav = page.getByRole("link", { name: "Progress", exact: true });
  // The page left behind lists it too, until the next one is there.
  await expect(
    page
      .getByRole("navigation", { name: "Library" })
      .getByRole("link", { name: "Audit trail" }),
  ).toBeVisible();
  await expect(nav).toHaveCount(0);

  await page.goto("/#/progress");
  await page.getByRole("button", { name: "Turn On Progress" }).click();
  await expect(nav).toBeVisible();
  const today = page.getByRole("region", { name: "Today" });
  const before = Number(await today.locator("strong").textContent());

  await Steps.newProject(page, "Hedgerow");
  await Steps.capture(page, "Prune the apple tree");
  await Steps.capture(page, "Order new stakes");
  await page
    .locator("li.task", { hasText: "Prune the apple tree" })
    .getByRole("checkbox")
    .click();
  await Steps.synced(page);
  await nav.click();
  await expect(today.locator("strong")).toHaveText(String(before + 1));
  await expect(
    page.getByRole("listitem").filter({ hasText: "Hedgerow" }).last(),
  ).toContainText("1 of 2 tasks done, 1 by you this week");

  await page.getByText("Goals and Days Off").click();
  await page.getByLabel("Tasks a Day").fill("1");
  await page.getByLabel("Tasks a Day").press("Enter");
  await expect(today).toContainText("1 day in a row");
  await page.getByRole("button", { name: "Take a Break" }).click();
  await expect(page.getByText("You are on a break.")).toBeVisible();
  await page.getByRole("button", { name: "End the Break" }).click();

  await page.getByRole("button", { name: "Turn Off Progress" }).click();
  await expect(nav).toHaveCount(0);
  await page.goto("/#/manage/library");
  await kept.uncheck();
});

test("UX-36 a project can be kept as a template and started again, and goes in and out as CSV", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Canoe Week");
  const taskRow = (title: string): Locator =>
    page.locator("li.task", { hasText: title });
  await Steps.capture(page, "Rent a canoe tomorrow p1");
  await Steps.capture(page, "Return the canoe in 8 days");

  // Keep it as a template: dates count from its first day.
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Save as template" }).click();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved Canoe Week as a template")).toBeVisible();
  await Steps.library(page, "Templates");
  const card = page.getByRole("listitem", { name: "Canoe Week" });
  await card.getByText("2 tasks").click();
  await expect(card.locator("pre")).toHaveText(
    "Rent a canoe today p1\nReturn the canoe in 7 days",
  );

  // Change it as text, then start a project from it on a day of its own.
  await card.getByRole("button", { name: "Edit as Text" }).click();
  const text = page.getByRole("textbox", { name: "List as Text" });
  await text.fill(
    "## Before\nRent a canoe today p1\n  Ask for paddles\n## After\nReturn the canoe in 7 days",
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await card.getByRole("button", { name: "Use Template" }).click();
  await card.getByLabel("Project Name").fill("Canoe Again");
  await card.getByLabel("First Day").fill("2031-05-01");
  await card.getByRole("button", { name: "Start Project" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Canoe Again" }),
  ).toBeVisible();
  await expect(taskRow("Return the canoe")).toContainText("May 8");
  await expect(taskRow("Ask for paddles")).toBeVisible();

  // Out as a file, and back in.
  await page.getByRole("button", { name: "More", exact: true }).click();
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export open tasks as CSV" }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe("Canoe Again.csv");
  const file = await readFile(await download.path(), "utf8");
  expect(file).toContain("task,Return the canoe,,1,2031-05-08");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByLabel("Import CSV").setInputFiles({
    name: "more.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Type,Title,Date\nsection,After,\ntask,Dry the tent on monday,2031-05-09\n",
    ),
  });
  await expect(page.getByText("Imported 1 task")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "After" }).locator("li.task"),
  ).toHaveCount(2);

  // A starter adds its tasks to a project that is already under way.
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Add from template" }).click();
  const dialog = page.getByRole("form", { name: "Add from Template" });
  await dialog.getByLabel("Template").selectOption("Weekly Review");
  await dialog.getByRole("button", { name: "Add Tasks" }).click();
  await expect(taskRow("Empty the inbox")).toBeVisible();
});

test("UX-37 everything goes out as one file and comes back in, and the server backs itself up", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Attic Clearout");
  await Steps.capture(page, "Sort the old maps tomorrow p2");
  await Steps.synced(page);

  // Out as one file in an open format.
  const data = await Steps.openSettings(page, "Your Data");
  const saved = page.waitForEvent("download");
  await data.getByRole("link", { name: "Export Everything" }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe("waymark-export.zip");
  const bytes = await readFile(await download.path());

  // Another account starts empty, and has it all after an import.
  const { context, guest } = await Accounts.invite(page, browser, "Marlow");
  const theirs = await Steps.openSettings(guest, "Your Data");
  await expect(theirs.getByText("Server Backups")).toBeHidden();
  const picker = theirs.getByLabel("File to Import");
  await picker.setInputFiles({
    name: "holiday.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("not a ZIP"),
  });
  await expect(theirs.getByRole("alert")).toContainText("not a Waymark export");
  await picker.setInputFiles({
    name: "waymark-export.zip",
    mimeType: "application/zip",
    buffer: bytes,
  });
  await expect(guest.getByText(/^Added \d+ tasks?/)).toBeVisible();
  await guest.getByRole("link", { name: "Attic Clearout" }).click();
  await expect(
    guest.locator("li.task", { hasText: "Sort the old maps" }),
  ).toContainText("Tomorrow");
  await context.close();

  // The owner sees the daily backups, and can make one.
  await Steps.openSettings(page, "Your Data");
  const backups = data.getByRole("list", { name: "Backups" });
  await expect(backups.getByRole("listitem").first()).toBeVisible();
  const before = await backups.getByRole("listitem").count();
  await data.getByRole("button", { name: "Back Up Now" }).click();
  await expect(backups.getByRole("listitem")).toHaveCount(before + 1);
  await expect(data.getByRole("alert")).toBeHidden();
  await page.route("**/api/backups", async (route) => {
    const response = await route.fetch();
    const report: unknown = await response.json();
    assert.ok(typeof report === "object");
    await route.fulfill({
      response,
      json: { ...report, missing: 2, problem: "The disk is full" },
    });
  });
  await page.reload();
  const trouble = data.getByRole("alert");
  await expect(trouble).toContainText(
    "Backups have a problem: The disk is full",
  );
  await expect(trouble).toContainText("lacks 2 attached files");
});

test("UX-38 a token lets another program use the account until it is revoked", async ({
  page,
  request,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Weather Station");
  await Steps.synced(page);
  await Steps.openSettings(page, "Integrations");

  // The secret is shown once, when the token is made.
  const form = page.getByRole("form", { name: "New Token" });
  await form.getByLabel("Name").fill("Rain gauge");
  await form.getByLabel("Add and change tasks").check();
  await form.getByRole("button", { name: "Create Token" }).click();
  const secret = page.getByRole("textbox", { name: "New Token" });
  await expect(secret).toHaveValue(/^waymark_/);
  const headers = { authorization: `Bearer ${await secret.inputValue()}` };
  const row = page
    .getByRole("table", { name: "Tokens" })
    .getByRole("row", { name: /^Rain gauge/ });
  await expect(row.getByRole("cell").first()).toHaveText(
    "tasks:readtasks:writeprojects:read",
  );
  await expect(row.locator("[data-name='Last Used']")).toHaveText("Never");

  // Beside it is what to run where it is used, each command whole at any width.
  const setup = page.getByRole("region", { name: "Set Up an Agent" });
  const signIn = setup.getByRole("group", { name: "Sign In" });
  await expect(signIn).toContainText(
    `--base-url https://127.0.0.1:${String(Steps.port(0))}/api/v1 auth login`,
  );
  expect(
    await signIn
      .locator("code")
      .evaluate((code) => code.scrollWidth <= code.clientWidth),
  ).toBe(true);

  // What a program adds shows up in the app, here as soon as the window is used again.
  const added = await request.post("/api/v1/tasks", {
    headers,
    data: { line: "Empty the gauge tomorrow p1 #Weather Station" },
  });
  expect(added.status()).toBe(201);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByRole("link", { name: "Weather Station" }).click();
  await expect(
    page.locator("li.task", { hasText: "Empty the gauge" }),
  ).toContainText("Tomorrow");

  // Revoking asks first, then the token stops working.
  await Steps.openSettings(page, "Integrations");
  await expect(secret).toBeHidden();
  await page.getByRole("button", { name: "Revoke Rain gauge" }).click();
  await Steps.confirm(page, "Revoke", "Rain gauge");
  await expect(page.getByText("No tokens yet.")).toBeVisible();
  const refused = await request.get("/api/v1/user", { headers });
  expect(refused.status()).toBe(401);
});

test("UX-39 a webhook tells another program what happens", async ({ page }) => {
  // The other program: it keeps the type and headers of what it gets.
  const got: { type: string; signature: unknown }[] = [];
  const program = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const message: unknown = JSON.parse(Buffer.concat(chunks).toString());
      assert.ok(typeof message === "object" && message !== null);
      assert.ok("type" in message && typeof message.type === "string");
      const { type } = message;
      got.push({ type, signature: request.headers["webhook-signature"] });
      response.writeHead(204).end();
    });
  });
  await new Promise<void>((resolve) => {
    program.listen(0, "127.0.0.1", resolve);
  });
  const listening = program.address();
  assert.ok(typeof listening === "object" && listening !== null);
  const { port } = listening;
  const address = `http://127.0.0.1:${String(port)}/hook`;

  await Accounts.signIn(page);
  await Steps.openSettings(page, "Integrations");
  const form = page.getByRole("form", { name: "New Webhook" });
  await form.getByLabel("Address").fill(address);
  await form.getByRole("button", { name: "Create Webhook" }).click();
  await expect(page.getByLabel("Signing Secret", { exact: true })).toHaveValue(
    /^whsec_/,
  );

  const list = page.getByRole("list", { name: "Webhooks" });
  await list.getByRole("button", { name: "Send Test" }).click();
  await expect.poll(() => got.map(({ type }) => type)).toEqual(["test"]);
  expect(got[0]?.signature).toMatch(/^v1,/);

  // Added and Completed are chosen from the start, so a change of priority says nothing.
  await Steps.newProject(page, "Lighthouse");
  await Steps.capture(page, "Polish the lens");
  const row = page.locator("li.task", { hasText: "Polish the lens" });
  await row.getByRole("checkbox").click();
  await expect
    .poll(() => got.map(({ type }) => type))
    .toEqual(["test", "task.added", "task.completed"]);

  // Once the program is gone, a test says so.
  await Steps.openSettings(page, "Integrations");
  await expect(list).toContainText("Last sent");
  program.closeAllConnections();
  await new Promise((resolve) => program.close(resolve));
  await list.getByRole("button", { name: "Send Test" }).click();
  await expect(page.getByRole("alert")).toContainText("Nothing answered");
  await list.getByRole("button", { name: `Remove ${address}` }).click();
  await Steps.confirm(page, "Remove", address);
  await expect(page.getByText("No webhooks yet.")).toBeVisible();
});

test("UX-40 email becomes a task in the project its address is for", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Quince Grove");
  await Steps.openSettings(page, "Integrations");
  const form = page.getByRole("form", { name: "New Address" });
  await form.getByLabel("Add Tasks To").selectOption("Quince Grove");
  await form.getByRole("button", { name: "Create Address" }).click();
  const list = page.getByRole("list", { name: "Addresses" });
  await expect(list).toContainText("Adds to Quince Grove");
  const address = await list.getByRole("link").innerText();

  await Doings.sendEmail(
    address,
    "Fwd: Prune the pear tree p1",
    "Before the frost.",
  );
  await page.getByRole("button", { name: "Check for Email Now" }).click();
  await expect(page.getByText("Checked for new email")).toBeVisible();
  await page.getByRole("link", { name: "Quince Grove" }).click();
  const row = page.locator("li.task", { hasText: "Prune the pear tree" });
  await expect(row).toContainText("Before the frost.");

  // A removed address adds nothing more.
  await Steps.openSettings(page, "Integrations");
  await list.getByRole("button", { name: `Remove ${address}` }).click();
  await Steps.confirm(page, "Remove", address);
  await expect(page.getByText("Address removed")).toBeVisible();
  await expect(list).toBeHidden();
});

test("UX-41 lists from another task manager come over in one file", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Hazel");
  const data = await Steps.openSettings(guest, "Your Data");
  const picker = data.getByLabel("File to Import");
  await picker.setInputFiles({
    name: "settings.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(data.getByRole("alert")).toContainText("JSON file");
  await picker.setInputFiles({
    name: "board.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        name: "Greenhouse",
        lists: [{ id: "l1", name: "To Build", pos: 1 }],
        cards: [
          { id: "c1", idList: "l1", name: "Lay the base", pos: 1 },
          { id: "c2", idList: "l1", name: "Fit the glass", pos: 2 },
        ],
        checklists: [
          {
            id: "k1",
            idCard: "c1",
            checkItems: [{ id: "i1", name: "Level the ground" }],
          },
        ],
      }),
    ),
  });
  await expect(guest.getByText("Added 3 tasks and 1 project")).toBeVisible();
  await expect(data.getByText("Left Out")).toHaveCount(0);

  // What did not come over is said, and stays to be read.
  await picker.setInputFiles({
    name: "shed.ics",
    mimeType: "text/calendar",
    buffer: Buffer.from(
      "BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VEVENT\nBEGIN:VTODO\nSUMMARY:Oil the door\nEND:VTODO\nEND:VCALENDAR",
    ),
  });
  await expect(data.getByRole("status")).toContainText(
    "1 line or item that held no task",
  );
  await guest.getByRole("link", { name: "Greenhouse" }).click();
  const section = guest.getByRole("region", { name: "To Build" });
  await expect(section.locator("li.task")).toHaveCount(3);
  await expect(section).toContainText("Level the ground");
  await context.close();
});

test("UX-50 a refused change is shown until it is dismissed", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.route("**/api/sync/commands?*", async (route) => {
    // The server refuses a date that does not exist.
    const body = (route.request().postData() ?? "").replaceAll(
      '"deadline":null',
      '"deadline":"2026-02-30"',
    );
    await route.continue({ postData: body });
  });
  await Steps.capture(page, "Paint the porch");
  const notice = page.getByRole("alert", { name: "Changes Not Saved" });
  await expect(notice).toContainText("Paint the porch");
  await expect(notice).toContainText("Not a real calendar date");
  await expect(
    page.locator("li.task", { hasText: "Paint the porch" }),
  ).toHaveCount(0);
  await notice.getByRole("button", { name: "Dismiss" }).click();
  await expect(notice).toHaveCount(0);
});

test("UX-51 signing out waits for the server and leaves nothing behind", async ({
  page,
  context,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/query/private%20matter");
  await context.setOffline(true);
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search or Run a Command").fill("Sign Out");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Can't sign out while")).toBeVisible();
  await context.setOffline(false);
  await expect(
    page.getByRole("status").filter({ hasText: "Synced" }),
  ).toBeVisible({ timeout: 15_000 });
  const general = await Steps.openSettings(page, "General");
  await general.getByRole("button", { name: "Sign Out" }).click();
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  await Accounts.signIn(page);
});

test("UX-59 every detail of a task has a control of its own", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Boathouse");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Slipway");
  await page.getByRole("textbox", { name: "Add section" }).press("Enter");
  await Steps.capture(page, "Varnish the skiff");
  const row = page.locator(".view li.task", { hasText: "the skiff" });
  await Steps.open(row);
  const panel = page.getByRole("complementary", { name: "Task Details" });

  // A name that reads like a date is still only a name here.
  const title = panel.getByRole("textbox", { name: "Title" });
  await title.fill("Oil the skiff tomorrow");
  await title.press("Enter");
  await expect(row.locator(".task-title")).toHaveText("Oil the skiff tomorrow");
  await expect(row.locator(".due")).toHaveCount(0);
  await title.fill("x".repeat(501));
  await title.press("Enter");
  await expect(page.getByText(/^Not saved/)).toBeVisible();
  await expect(title).toHaveValue("x".repeat(501));
  await panel.getByRole("button", { name: "Close" }).click();
  await Steps.open(row);
  await expect(title).toHaveValue("x".repeat(501));
  await title.fill("Not this");
  await title.press("Escape");
  await expect(title).toHaveValue("Oil the skiff tomorrow");

  await panel.getByRole("button", { name: /^Date/ }).click();
  const due = panel.getByRole("group", { name: "Pick a Date" });
  await due.getByRole("textbox", { name: "Type a Date" }).fill("1/27/2031 4pm");
  await expect(due.getByRole("status")).toContainText("Mon, Jan 27, 4pm");
  await page.keyboard.press("Enter");
  await expect(due).toHaveCount(0);
  await expect(row.locator(".due")).toHaveText("Jan 27, 2031 4pm");
  await panel.getByRole("button", { name: /^Date/ }).click();
  await due.getByRole("button", { name: "27, Jan 27, 2031" }).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  const next = due.getByRole("button", { name: "28, Jan 28, 2031" });
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row.locator(".due")).toHaveText("Jan 28, 2031 4pm");
  await due.getByLabel("Time").fill("09:30");
  await expect(row.locator(".due")).toHaveText("Jan 28, 2031 9:30am");
  await due.getByLabel("Duration").selectOption("1 hour 30 minutes");
  await page.keyboard.press("Escape");
  await expect(due).toHaveCount(0);
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: /^Deadline/ }).click();
  await panel.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await expect(row.locator(".deadline")).toHaveText("Deadline Tomorrow");

  await Steps.choose(panel, "Priority", "Priority 2");
  await expect(row).toHaveClass(/prio-2/);
  await Steps.choose(panel, "Section", "Slipway");
  await expect(
    page
      .getByRole("region", { name: "Slipway" })
      .locator("li.task", { hasText: "Oil the skiff" }),
  ).toBeVisible();

  await panel.getByRole("button", { name: "Add Label" }).click();
  await panel
    .getByRole("textbox", { name: "Find or Create a Label" })
    .fill("boats");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(row).toContainText("@boats");

  await panel.getByRole("button", { name: "Add Reminder" }).click();
  const remind = panel.getByRole("group", { name: "Pick a Reminder" });
  await remind.getByRole("button", { name: "1 hour before" }).click();
  await panel.getByRole("button", { name: "Add Reminder" }).click();
  await remind
    .getByRole("textbox", { name: "Type a Reminder" })
    .fill("jan 5 2031");
  await page.keyboard.press("Enter");
  await remind.getByRole("button", { name: /^Remind Me .*Jan 5, 9am/ }).click();
  await expect(row).toContainText("2 Reminders");
  await panel.getByRole("button", { name: "Remove 1 hour before" }).click();
  await expect(row).toContainText("1 Reminder");

  // All of it is in the line too, for those who would rather type.
  await Doings.editAsText(page);
  await expect(panel.getByRole("textbox", { name: "Task Line" })).toHaveValue(
    /Oil the skiff .*tomorrow .*jan 28 2031 at 9:30am/i,
  );
  // One way to change a thing at a time, so neither writes over the other.
  await expect(panel.getByLabel("Priority")).toHaveCount(0);
  await panel.getByRole("textbox", { name: "Task Line" }).press("End");
  await page.keyboard.type(" @oiled");
  await panel.getByRole("button", { name: "More for This Task" }).click();
  await panel.getByRole("button", { name: "Turn into a note" }).click();
  await panel.getByRole("textbox", { name: "Task Line" }).press("Enter");
  await expect(row).toContainText("@oiled");
  await expect(row.getByRole("checkbox")).toHaveCount(0);
});

test("UX-60 a completed task is crossed out, then fades away", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Finish Line");
  await Steps.capture(page, "Cross me out");
  await Steps.capture(page, "Vanish at once");
  const row = (title: string): Locator =>
    page.locator("li.task", { hasText: title });
  await row("Cross me out").getByRole("checkbox").click();
  await expect(row("Cross me out")).toHaveClass(/leaving/);
  await expect(row("Cross me out").getByRole("checkbox")).toBeChecked();
  await expect(row("Cross me out").locator(".task-title")).toHaveCSS(
    "text-decoration-line",
    "line-through",
  );
  await expect(row("Cross me out")).toHaveCount(0, { timeout: 2_000 });

  // A task that repeats leaves and comes back; what is under it was not done.
  await Steps.capture(page, "Sweep the line every day");
  await Steps.open(row("Sweep the line"));
  await page.getByRole("button", { name: "Add a sub-task" }).click();
  await page
    .getByRole("textbox", { name: "New Sub-Task" })
    .fill("Find a broom");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Close" }).click();
  const broom = page.locator(".view li.task", { hasText: "Find a broom" });
  const sweep = page.locator(".view li.task", { hasText: "Sweep the line" });
  await sweep.getByRole("checkbox").click();
  await expect(sweep).toHaveClass(/leaving/);
  await expect(broom).not.toHaveClass(/leaving/);
  await expect(sweep.locator(".due")).toContainText("Tomorrow");

  const appearance = await Steps.openSettings(page, "Appearance");
  await appearance.getByLabel("Off", { exact: true }).check();
  await page.getByRole("link", { name: "Finish Line" }).click();
  // Watched from inside the page, as it would be gone before a test could look.
  const seen = page.evaluate(
    async () =>
      new Promise<boolean>((resolve) => {
        const watcher = new MutationObserver(() => {
          if (document.querySelector(".leaving") !== null) {
            resolve(true);
          }
        });
        watcher.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
        });
        setTimeout(() => {
          resolve(false);
        }, 700);
      }),
  );
  await row("Vanish at once").getByRole("checkbox").click();
  expect(await seen).toBe(false);
  await expect(row("Vanish at once")).toHaveCount(0);
  await (
    await Steps.openSettings(page, "Appearance")
  )
    .getByLabel("Normal", { exact: true })
    .check();
});

test("UX-61 the task pressed last stays selected, and keys act on it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Pointer Post");
  for (const title of ["Point one", "Point two", "Point three", "Point four"]) {
    await Steps.capture(page, title);
  }
  await Steps.blur(page);
  const row = (title: string): Locator =>
    page.locator("li.task", { hasText: title });
  await page.keyboard.press("ArrowDown");
  await expect(row("Point one")).toHaveClass(/selected/);

  // Passing over others with the pointer changes nothing.
  await row("Point two").hover();
  await row("Point three").hover();
  await expect(page.locator("li.task.selected")).toHaveCount(1);
  await page.keyboard.press("2");
  await expect(row("Point one")).toHaveClass(/prio-2/);
  await expect(row("Point three")).toHaveClass(/prio-4/);

  // A press does, and the arrows go on from it.
  await Steps.light(row("Point three"));
  await expect(page.locator("li.task.selected")).toHaveCount(1);
  await row("Point one").hover();
  await page.keyboard.press("ArrowDown");
  await expect(row("Point four")).toHaveClass(/selected/);

  // O is for the highlighted task, not for one opened before.
  const details = page.getByRole("complementary", { name: "Task Details" });
  await Steps.open(row("Point one"));
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await Steps.light(row("Point four"));
  await page.keyboard.press("3");
  await page.keyboard.press("o");
  await expect(details.getByRole("textbox").first()).toHaveValue(/Point four/);
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);

  // With the last task done, the keys go on from the one after it.
  await Steps.light(row("Point two"));
  await page.keyboard.press("e");
  await expect(row("Point two")).toHaveCount(0);
  await expect(row("Point three")).toHaveClass(/selected/);
});

test("UX-61 keys leave alone what is out of sight or deleted", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Lee Shore");
  await Steps.capture(page, "Main sail");
  const details = page.getByRole("complementary", { name: "Task Details" });
  const heading = page.getByRole("heading", { level: 1 });
  const sail = page.locator(".view li.task", { hasText: "Main sail" });
  const part = details.locator("li.task", { hasText: "Reef point" });
  await Steps.open(sail);
  await page.getByRole("button", { name: "Add a sub-task" }).click();
  await page.getByRole("textbox", { name: "New Sub-Task" }).fill("Reef point");
  await page.keyboard.press("Enter");
  await expect(part).toBeVisible();

  // Elsewhere, a sub-task highlighted before is not selected, though it is still shown.
  await Steps.blur(page);
  await Steps.light(part);
  await heading.hover();
  await page.keyboard.press("g");
  await page.keyboard.press("t");
  await expect(heading).toHaveText("Today");
  await page.keyboard.press("Delete");
  await expect(part).toBeVisible();

  // Nor after a link in the sidebar.
  await page.getByRole("link", { name: "Lee Shore" }).click();
  await Steps.light(part);
  await page.getByRole("link", { name: "Today" }).click();
  await expect(heading).toHaveText("Today");
  await page.keyboard.press("Delete");
  await expect(part).toBeVisible();

  // A board shows no sub-tasks, so without the details this one cannot be meant.
  await page.getByRole("link", { name: "Lee Shore" }).click();
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByLabel("Layout").selectOption({ label: "Board" });
  await page.keyboard.press("Escape");
  await Steps.blur(page);
  await Steps.light(part);
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(sail).toHaveClass(/selected/);
  await expect(sail).toContainText("0/1");

  // A deleted task takes no changes until it is restored.
  await Steps.light(sail);
  await page.keyboard.press("Delete");
  await expect(sail).toHaveCount(0);
  // Nor does the task open elsewhere take the key meant for it.
  await Steps.capture(page, "Jib sheet");
  await Steps.open(page.locator(".view li.task", { hasText: "Jib sheet" }));
  await expect(details).toBeVisible();
  await page.goto("/#/trash");
  await expect(sail).toBeVisible();
  await Steps.blur(page);
  await page.keyboard.press("ArrowDown");
  await expect(sail).toHaveClass(/selected/);
  await page.keyboard.press("1");
  await expect(sail).toHaveClass(/prio-4/);
  await expect(
    details.getByRole("button", { name: "Priority: Priority 4" }),
  ).toBeVisible();
});

test("UX-61 keys go on from what they changed last", async ({ page }) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Ebb Table");
  for (const title of ["Ebb one", "Ebb two", "Ebb three", "Ebb four"]) {
    await Steps.capture(page, title);
  }
  const row = (title: string): Locator =>
    page.locator(".view li.task", { hasText: title });
  const heading = page.getByRole("heading", { level: 1 });
  await Steps.blur(page);

  // Selected ones go; then the keys mean the row that is lit, not the one under the pointer.
  await Steps.light(row("Ebb one"));
  await page.keyboard.press("x");
  await row("Ebb four").hover();
  await page.keyboard.press("Delete");
  await expect(row("Ebb one")).toHaveCount(0);
  await expect(row("Ebb two")).toHaveClass(/selected/);
  await page.keyboard.press("Delete");
  await expect(row("Ebb two")).toHaveCount(0);
  await expect(row("Ebb four")).toBeVisible();

  // A list written as text has no task to act on.
  await Steps.light(row("Ebb four"));
  await Steps.pressMore(page, "Edit as text");
  await heading.click();
  await Steps.blur(page);
  await page.keyboard.press("Delete");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(row("Ebb four")).toBeVisible();
});

test("UX-61 keys on a calendar act on the task pressed last, or on none", async ({
  page,
}) => {
  await Accounts.signIn(page);
  // Tall enough for both ends of a drag, as a page that scrolls under it ends the drag.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await Steps.newProject(page, "Tide Table");
  await Steps.capture(page, "High water today 10am");
  await Steps.capture(page, "Low water");
  await Steps.capture(page, "Slack water today 2pm");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByLabel("Layout").selectOption({ label: "Calendar Day" });
  await page.keyboard.press("Escape");
  await Steps.blur(page);
  const item = (title: string): Locator =>
    page.locator(".cal-task", { hasText: title });
  const body = (title: string): Locator =>
    item(title).locator(".cal-task-body");
  // A press on a calendar opens the task; its keys go on once that is shut.
  const press = async (title: string): Promise<void> => {
    await body(title).click();
    await page.keyboard.press("Escape");
  };

  // Something not planned yet, beside the calendar, is what Delete means here.
  await press("High water");
  await page.keyboard.press("1");
  await expect(item("High water")).toHaveClass(/prio-1/);
  await press("Low water");
  await page.keyboard.press("Delete");
  await expect(item("Low water")).toHaveCount(0);
  await expect(item("High water")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();

  // A selected task that was finished is not dragged along with the rest.
  await body("High water").click({ modifiers: ["Shift"] });
  await expect(
    page.getByRole("toolbar", { name: "Bulk Actions" }),
  ).toBeVisible();
  await body("Slack water").click({ modifiers: ["Shift"] });
  await item("High water").getByRole("checkbox").click();
  await expect(item("High water")).toHaveCount(0);
  await expect(
    page.getByRole("toolbar", { name: "Bulk Actions" }).getByRole("status"),
  ).toHaveText("1 Selected");
  await body("Slack water").dragTo(body("Low water"));
  await expect(page.getByText("Moved task")).toBeVisible();
  await page.keyboard.press("Escape");

  // Another day's task is not on this page, so selecting all leaves it out.
  await Steps.capture(page, "Spring tide tomorrow 9am");
  await Steps.blur(page);
  await body("Low water").click({ modifiers: ["Shift"] });
  const bar = page.getByRole("toolbar", { name: "Bulk Actions" });
  await bar.getByRole("button", { name: "Select All" }).click();
  await expect(bar.getByRole("status")).toHaveText("2 Selected");
  await page.getByRole("button", { name: "Later", exact: true }).click();
  await expect(item("Spring tide")).toBeVisible();
  await expect(item("Spring tide")).not.toHaveClass(/marked/);
  await bar.getByRole("button", { name: "Clear Selection" }).click();

  // A task pressed before going elsewhere is not there to be deleted.
  await press("Low water");
  await page.keyboard.press("g");
  await page.keyboard.press("t");
  await expect(
    page.getByRole("heading", { level: 1, name: "Today" }),
  ).toBeVisible();
  await page.keyboard.press("Delete");
  await page.getByRole("link", { name: "Tide Table" }).click();
  await expect(item("Low water")).toBeVisible();
});

test("UX-62 dragging one of several selected tasks moves them all", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Caravan");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Over Here");
  await page.getByRole("textbox", { name: "Add section" }).press("Enter");
  for (const title of ["Camel one", "Camel two", "Camel three"]) {
    await Steps.capture(page, title);
  }
  const body = (title: string): Locator =>
    page.locator("li.task", { hasText: title }).locator(".task-body");
  await body("Camel one").click({ modifiers: ["Shift"] });
  await body("Camel three").click({ modifiers: ["Shift"] });
  const there = page.getByRole("region", { name: "Over Here" });
  await Doings.dragOver(page, body("Camel three"), there);
  await expect(there.locator(".task-title")).toHaveText([
    "Camel one",
    "Camel three",
  ]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(there.locator(".task-title")).toHaveCount(0);
  await expect(page.locator(".view .task-title")).toHaveText([
    "Camel one",
    "Camel two",
    "Camel three",
  ]);

  // Only the label dragged from is taken off, from each of them.
  await Steps.capture(page, "Load water @amber @desert|sand");
  await Steps.capture(page, "Load dates @desert|sand");
  await Steps.capture(page, "Load tents @oasis");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByLabel("Group By").selectOption({ label: "Label" });
  await page.keyboard.press("Escape");
  const under = (label: string, title: string): Locator =>
    page
      .getByRole("region", { name: label })
      .locator("li.task", { hasText: title })
      .locator(".task-body");
  await page.keyboard.press("Escape");
  await under("@desert|sand", "Load water").click({ modifiers: ["Shift"] });
  await under("@desert|sand", "Load dates").click({ modifiers: ["Shift"] });
  await Doings.dragOver(
    page,
    under("@desert|sand", "Load dates"),
    page.getByRole("region", { name: "@oasis" }),
  );
  await expect(under("@oasis", "Load water")).toBeVisible();
  await expect(under("@oasis", "Load dates")).toBeVisible();
  await expect(under("@amber", "Load water")).toBeVisible();
  await expect(page.getByRole("region", { name: "@desert|sand" })).toHaveCount(
    0,
  );
});

test("UX-63 a list being written as text stays with its list", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "First Scroll");
  await Steps.capture(page, "Keep this safe");
  await Steps.newProject(page, "Second Scroll");
  await page.getByRole("link", { name: "First Scroll" }).click();
  await Steps.pressMore(page, "Edit as text");
  const area = page.getByRole("textbox", { name: "List as Text" });
  await expect(area).toHaveValue("[1] Keep this safe");
  await area.fill("[1] Keep this safe\nAnd this new one");
  await page.getByRole("link", { name: "Second Scroll" }).click();
  await expect(area).toHaveCount(0);
  await page.getByRole("link", { name: "First Scroll" }).click();
  await expect(area).toHaveValue("[1] Keep this safe\nAnd this new one");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".view .task-title")).toHaveText([
    "Keep this safe",
    "And this new one",
  ]);

  // What is typed survives a change of layout too.
  const line = page.getByRole("textbox", { name: "Add Task" });
  await line.fill("Half a thou");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByLabel("Layout").selectOption({ label: "Board" });
  await page.keyboard.press("Escape");
  await expect(line).toHaveValue("Half a thou");

  // But it is not offered to another list, where it would go somewhere else.
  await page.getByRole("link", { name: "Second Scroll" }).click();
  await expect(line).toHaveValue("");
  await page.getByRole("link", { name: "First Scroll" }).click();
  await expect(line).toHaveValue("Half a thou");
  await line.fill("");

  // Pasted lines stay an addition, whatever else is asked for while they wait.
  await line.focus();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/plain", "Pasted one\nPasted two");
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true }),
    );
  });
  await expect(area).toHaveValue("Pasted one\nPasted two");
  await Steps.pressMore(page, "Edit as text");
  await expect(
    page.getByText("Save or cancel the text below first."),
  ).toBeVisible();
  await area.fill("Pasted one\nPasted two\nPasted three");
  await page.getByRole("button", { name: "Add 3 tasks" }).click();
  await expect(page.locator(".view .task-title")).toHaveCount(5);

  // Putting the project away and back keeps what was written last.
  await Steps.pressMore(page, "Edit as text");
  await area.fill("Only this is left");
  await Steps.pressMore(page, "Archive");
  await expect(area).toHaveCount(0);
  await page.getByRole("button", { name: "Unarchive" }).click();
  await expect(area).toHaveValue("Only this is left");
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("UX-57 text begun earlier cannot put a task into a project archived since", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Old Mill");
  await Steps.newProject(page, "New Mill");
  await Steps.capture(page, "Grind the flour");
  await Steps.pressMore(page, "Edit as text");
  const area = page.getByRole("textbox", { name: "List as Text" });
  await area.fill("[1] Grind the flour\n  Sift it twice");

  // Meanwhile its parent moves to another project, which is then archived.
  await page.goto("/#/today");
  await page.getByRole("button", { name: "Search" }).click();
  const search = page.getByRole("dialog", { name: "Search" });
  await search.getByRole("textbox").fill("Grind the flour");
  await expect(
    search.getByRole("button", { name: "Grind the flour New Mill" }),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("complementary", { name: "Task Details" });
  await Steps.choose(panel, "Project", "Old Mill");
  await panel.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "Old Mill" }).click();
  await Steps.pressMore(page, "Archive");

  await page.getByRole("link", { name: "New Mill" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Not saved: a task would go to Old Mill"),
  ).toBeVisible();
  await expect(area).toHaveValue("[1] Grind the flour\n  Sift it twice");
  await page.getByRole("button", { name: "Cancel" }).click();

  // Nor does a line that named a project land in this one once that is put away.
  await page.getByRole("link", { name: "New Mill" }).click();
  await Steps.newProject(page, "Payroll");
  await page.getByRole("link", { name: "New Mill" }).click();
  await Steps.pressMore(page, "Edit as text");
  await area.fill("Bonus for the miller #Payroll");
  await page.getByRole("link", { name: "Payroll" }).click();
  await Steps.pressMore(page, "Archive");
  await page.getByRole("link", { name: "New Mill" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Not saved: a task would go to Payroll"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("UX-64 a message can be closed or swiped away", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.capture(page, "Wipe the bench");
  await Steps.capture(page, "Wipe the shelf");
  await page.getByRole("checkbox", { name: "Complete Wipe the bench" }).click();
  const message = page.locator(".toast");
  await expect(message).toBeVisible();
  await message.getByRole("button", { name: "Dismiss Message" }).click();
  // At once, not after the six seconds it would stay.
  await expect(message).toHaveCount(0, { timeout: 1_500 });
  await Steps.synced(page);

  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 740 },
  });
  const phone = await context.newPage();
  await Accounts.signIn(phone);
  await phone.getByRole("checkbox", { name: "Complete Wipe the shelf" }).tap();
  const shown = phone.locator(".toast");
  await expect(shown).toBeVisible();
  // A short slip is not a swipe, and a swipe over Undo does not undo.
  await Finger.swipe(phone, shown, 30);
  await expect(shown).not.toHaveAttribute("style", /translate/);
  await expect(shown).toBeVisible();
  await Finger.swipe(phone, shown.getByRole("button", { name: "Undo" }), -120);
  await expect(shown).toHaveCount(0, { timeout: 1_500 });
  await expect(
    phone.locator("li.task", { hasText: "Wipe the shelf" }),
  ).toHaveCount(0);

  // However long a message is, its buttons stay within reach.
  const long = "W".repeat(2_000);
  const email = (await Steps.openSettings(phone, "Notifications")).getByRole(
    "group",
    {
      name: "Email",
    },
  );
  await email.getByRole("button").first().click();
  await email.getByRole("textbox").fill(long);
  await email.getByRole("textbox").press("Enter");
  await expect(shown).toContainText(long);
  await expect(
    shown.getByRole("button", { name: "Dismiss Message" }),
  ).toBeInViewport({ ratio: 1 });
  await Steps.synced(phone);
  await context.close();
});

test("UX-65 tasks can be added over plain HTTP", async ({
  page: usual,
  browser,
}, testInfo) => {
  await Accounts.signIn(usual);
  // Browsers hold some features back from an address that is neither HTTPS nor localhost.
  const { channel } = testInfo.project.use;
  const plain = await browser.browserType().launch({
    args: ["--host-resolver-rules=MAP waymark.test 127.0.0.1"],
    ...(channel === undefined ? {} : { channel }),
  });
  const page = await plain.newPage({
    baseURL: `http://waymark.test:${String(Steps.port(3))}`,
  });
  await Accounts.signIn(page);
  expect(await page.evaluate(() => isSecureContext)).toBe(false);
  await Steps.capture(page, "Sent in plain");
  await Steps.synced(page);
  await page.reload();
  await expect(
    page.locator("li.task", { hasText: "Sent in plain" }),
  ).toHaveCount(1);
  // Undo and history go without what the browser holds back, too.
  const row = page.locator("li.task", { hasText: "Sent in plain" });
  await page.getByRole("checkbox", { name: "Complete Sent in plain" }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row).toHaveCount(1);
  await Steps.synced(page);
  await page.reload();
  await expect(row).toHaveCount(1);
  await page.goto("/#/history");
  await page.getByRole("button", { name: "Copy as Markdown" }).click();
  await expect(page.getByText("only over HTTPS")).toBeVisible();
  await plain.close();
});

test("UX-66 Waymark speaks HTTPS and nothing else", async ({
  page,
  baseURL,
}) => {
  await Accounts.signIn(page);
  expect(await page.evaluate(() => isSecureContext)).toBe(true);
  const cookies = await page.context().cookies();
  expect(cookies).toEqual([
    expect.objectContaining({ name: "__Host-waymark_session", secure: true }),
  ]);
  const plain = (baseURL ?? "").replace("https:", "http:");
  await expect(page.request.get(`${plain}/api/health`)).rejects.toThrow();
});

test("UX-67 parts of the sidebar fold away, and a name is typed under its heading", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/manage/labels");
  await page
    .getByRole("region", { name: "Labels" })
    .getByRole("checkbox", { name: "Show in Sidebar" })
    .check();
  for (const [part, add] of [
    ["Projects", "New Project"],
    ["Labels", "New Label"],
  ] as const) {
    const nav = page.getByRole("navigation", { name: part });
    const heading = nav.getByRole("button", { name: part });
    await nav.getByRole("button", { name: add }).click();
    const field = await nav.getByRole("textbox", { name: add }).boundingBox();
    const above = await heading.boundingBox();
    expect(field?.y).toBeGreaterThanOrEqual(
      (above?.y ?? 0) + (above?.height ?? 0),
    );
    await page.keyboard.press("Escape");
  }

  const projects = page.getByRole("navigation", { name: "Projects" });
  const heading = projects.getByRole("button", { name: "Projects" });
  await Steps.newProject(page, "Foldaway");
  await heading.click();
  await expect(projects.getByRole("link", { name: "Foldaway" })).toHaveCount(0);
  await Steps.synced(page);
  await page.reload();
  await expect(heading).toHaveAttribute("aria-expanded", "false");
  // Adding shows the part again, so what was added can be seen.
  await Steps.newProject(page, "Unfolded");
  await expect(projects.getByRole("link", { name: "Foldaway" })).toBeVisible();
});

test("UX-68 a filter is written, changed, renamed, and deleted", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  await Steps.capture(page, "Renew the passport p1 @papers");
  await Steps.capture(page, "File the receipts @papers");
  await page.goto("/#/manage/filters");
  const manage = page.getByRole("region", { name: "Filters" });
  await manage.getByRole("button", { name: "New Filter" }).click();
  await page.keyboard.type("Papers First");
  await page.getByRole("textbox", { name: "Query" }).fill("@papers & (");
  await page.keyboard.press("Enter");
  await expect(manage.getByRole("alert")).toBeVisible();
  await page.getByRole("textbox", { name: "Query" }).fill("@papers & p1");
  await page.keyboard.press("Enter");
  const filters = page.getByRole("navigation", { name: "Filters" });
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText(/Papers First/);
  await expect(page.locator("main li.task")).toHaveText([/Renew the passport/]);

  await page.getByRole("button", { name: "@papers & p1" }).click();
  // A query that cannot be read stays in the field, with the reason.
  const query = page.getByRole("textbox", { name: "Query" });
  await query.fill("@papers & (");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(query).toHaveValue("@papers & (");
  await query.fill("@papers");
  await page.keyboard.press("Enter");
  await expect(page.locator("main li.task")).toHaveCount(2);
  await Steps.synced(page);
  await page.reload();
  await expect(page.locator("main li.task")).toHaveCount(2);

  await Steps.pressMore(page, "Rename");
  await page.getByRole("textbox", { name: "Rename" }).fill("Paperwork");
  await page.keyboard.press("Enter");
  await expect(filters.getByRole("link", { name: "Paperwork" })).toBeVisible();
  await Steps.pressMore(page, "Delete filter");
  await Steps.confirmDelete(page, "Paperwork");
  await expect(filters.getByRole("link", { name: "Paperwork" })).toHaveCount(0);
});

test("UX-69 a section that does not exist is made while a task is typed", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Rowing Club");
  await page.goto("/#/inbox");
  const line = page.getByRole("textbox", { name: "Add Task" });
  await line.pressSequentially("Varnish the oars #Rowing Club /Winter Work");
  await page
    .getByRole("option", { name: "Create section “Winter Work”" })
    .click();
  await expect(line).toBeFocused();
  await line.press("Enter");
  await page
    .getByRole("navigation", { name: "Projects" })
    .getByRole("link", { name: "Rowing Club" })
    .click();
  await expect(page.getByRole("region", { name: "Winter Work" })).toContainText(
    "Varnish the oars",
  );
});

test("UX-70 keys reach every field of the open task, and each field says what it is for", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Keyholes");
  await Steps.capture(page, "Cut a spare key");
  await Steps.open(page.locator("li.task"));
  const panel = page.getByRole("complementary", { name: "Task Details" });
  await expect(panel).toBeVisible();

  // The hierarchy first, then what matters, then when; labels last, as there can be many.
  const fields = await panel
    .locator("[data-field]")
    .evaluateAll((all) => all.map((one) => one.getAttribute("data-field")));
  expect(fields.filter((one) => one !== "title")).toEqual([
    "project",
    "priority",
    "due",
    "deadline",
    "reminders",
    "labels",
  ]);

  // Keys in an open list of choices are for the list, not for the task.
  const priority = panel.getByRole("button", { name: /^Priority:/ });
  await priority.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Escape");
  await expect(panel).toBeVisible();
  await expect(page.locator("li.task")).toHaveCount(1);
  await Steps.blur(page);

  await page.keyboard.press("d");
  await page.keyboard.type("tomorrow");
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("button", { name: /^Date/ })).toContainText(
    "Tomorrow",
  );
  await page.keyboard.press("Shift+D");
  await page.keyboard.type("in 5 days");
  await page.keyboard.press("Enter");
  await expect(
    panel.getByRole("button", { name: /^Deadline/ }),
  ).not.toContainText("None");
  await page.keyboard.press("l");
  await page.keyboard.type("metalwork");
  await page.keyboard.press("Enter");
  await expect(
    panel.getByRole("button", { name: "Remove @metalwork" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel.locator(".menu-card")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Add Label" })).toBeFocused();
  await page.keyboard.press("1");
  await expect(priority).toHaveText("Priority 1");
  // From the field the keys were at, Escape closes the task and goes back to the list, where Enter is for the title.
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("textbox", { name: "Title of Cut a spare key" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("o");
  await expect(panel).toBeVisible();
  await page.keyboard.press("s");
  await expect(
    page.getByText("This project has no sections yet."),
  ).toBeVisible();

  // The keys stay with the open task on another page, where nothing is selected.
  await page.goto("/#/notifications");
  await page.keyboard.press("2");
  await expect(priority).toHaveText("Priority 2");
  await page.keyboard.press("r");
  await expect(panel.locator(".menu-card")).toBeVisible();
  await page.keyboard.press("Escape");

  for (const [name, says] of [
    ["Date", /The day you plan to do it/],
    ["Deadline", /The day it has to be done by/],
  ] as const) {
    await expect(
      panel.getByTitle(says).filter({ hasText: name }).first(),
    ).toBeVisible();
  }
});

test("UX-71 the shortcuts open over the page and leave it as it was", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Cheat Sheet");
  await Steps.capture(page, "Learn one key");
  await Steps.open(page.locator("li.task"));
  const panel = page.getByRole("complementary", { name: "Task Details" });
  await expect(panel).toBeVisible();
  const before = page.url();
  await page.keyboard.press("?");
  const keys = page.getByRole("dialog", { name: "Keyboard Shortcuts" });
  await expect(keys).toBeVisible();
  // Keys belong to the list while it is open.
  await page.keyboard.press("e");
  await page.keyboard.press("Escape");
  await expect(keys).toHaveCount(0);
  await expect(panel).toBeVisible();
  await expect(page.locator("main li.task")).toHaveCount(1);
  expect(page.url()).toBe(before);
});

test("UX-72 tasks in a list are told apart, and so is the one the keys act on", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.setViewportSize({ width: 1600, height: 800 });
  await Steps.newProject(page, "Fence Line");
  for (const title of ["Post one", "Post two", "Post three"]) {
    await Steps.capture(page, title);
  }
  await Steps.blur(page);
  const rows = page.locator("main li.task .task-row, main li.task");
  expect(await rows.count()).toBeGreaterThanOrEqual(3);
  const look = async (
    title: string,
  ): Promise<readonly [string, string, string]> =>
    page
      .locator("main .task", { hasText: title })
      .last()
      .evaluate((row) => {
        const { borderTopWidth, backgroundColor, outlineStyle } =
          getComputedStyle(row);
        return [borderTopWidth, outlineStyle, backgroundColor] as const;
      });
  expect((await look("Post two"))[0]).toBe("1px");

  await page.mouse.move(700, 5);
  for (const title of ["Post one", "Post two"]) {
    await page
      .locator("main .task", { hasText: title })
      .last()
      .locator(".task-body")
      .click({ modifiers: ["Control"] });
  }
  // Both are filled alike, and only the one the keys act on has a line around it.
  await expect
    .poll(
      async () => (await look("Post two"))[2] === (await look("Post one"))[2],
    )
    .toBe(true);
  expect((await look("Post two"))[1]).toBe("solid");
  expect((await look("Post one"))[1]).toBe("none");

  // A menu opened with a key takes the keys after it, and the list of keys covers the bar.
  await page.keyboard.press("p");
  const bar = page.locator(".bulk-bar");
  // The search field, or the first name when all fit.
  await expect(
    bar.locator(".menu-card :is(input, button:not(.menu-back))").first(),
  ).toBeFocused();
  await page.keyboard.press("e");
  // Back to the list, to the button, and out of it.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(bar.locator(".menu-card")).toHaveCount(0);
  await expect(bar).toContainText("2 Selected");
  await page.keyboard.press("?");
  await expect(bar).toHaveAttribute("inert");
  await page.keyboard.press("Escape");
  await expect(page.locator("main li.task")).toHaveCount(3);

  // What was done is said in the corner, beside the bar and not above it.
  await page.keyboard.press("2");
  const toast = page.locator(".toast");
  await expect(toast).toBeVisible();
  const box = await toast.boundingBox();
  expect(800 - (box?.y ?? 0) - (box?.height ?? 0)).toBeLessThanOrEqual(24);
  expect((box?.x ?? 0) - 272).toBeLessThanOrEqual(24);
});

test("UX-74 a finger swipes a task to schedule or focus on it, and holds it to select", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { phone, close } = await Doings.openPhone(browser);
  for (const title of [
    "Swipe it first",
    "Swipe it later",
    "Hold it",
    "Tap it",
  ]) {
    await Steps.capture(phone, title);
  }
  const row = (title: string): Locator =>
    phone.locator("main li.task", { hasText: title });

  // A short slip is not a swipe; a long one to the left puts the task in the focus of today.
  const inFocus = row("Swipe it first").locator(".fact.focus");
  await Finger.swipe(phone, row("Swipe it first"), -30);
  await expect(inFocus).toHaveCount(0);
  await Finger.swipe(phone, row("Swipe it first"), -160);
  await expect(inFocus).toBeVisible();
  // Undo leaves the day as it was, so that a focus is still suggested for it in another test.
  // The browser takes a tap right after a swipe as the end of it, so this is a click.
  await phone.getByRole("button", { name: "Undo" }).click();
  await expect(inFocus).toHaveCount(0);

  // To the right, its date is ready to be chosen, without opening the task.
  await Finger.swipe(phone, row("Swipe it later"), 160);
  const panel = phone.locator(".panel");
  const date = phone.getByRole("dialog", { name: "Change Swipe it later" });
  await expect(date.getByRole("button", { name: "Tomorrow" })).toBeVisible();
  await expect(panel).toHaveCount(0);
  await phone.goBack();
  await expect(date).toHaveCount(0);
  await expect(row("Swipe it later")).toHaveCount(1);

  // Holding the checkbox selects the task and does not also complete it.
  await Finger.hold(phone, row("Tap it").getByRole("checkbox"));
  await expect(phone.locator(".bulk-bar")).toContainText("1 Selected");
  await expect(row("Tap it")).toHaveCount(1);
  await phone.getByRole("button", { name: "Clear Selection" }).click();

  // Holding selects; then a tap adds another instead of opening it.
  await Finger.hold(phone, row("Hold it"));
  const bar = phone.locator(".bulk-bar");
  await expect(bar).toContainText("1 Selected");
  await expect(panel).toHaveCount(0);
  await row("Tap it").locator(".task-body").tap();
  await expect(bar).toContainText("2 Selected");
  await expect(panel).toHaveCount(0);
  await bar.getByRole("button", { name: "Clear Selection" }).click();

  // Each side does what the account chose.
  const general = await Steps.openSettings(phone, "General");
  await general.getByLabel("Swipe Right").selectOption("select");
  await phone.goto("/#/inbox");
  await Finger.swipe(phone, row("Hold it"), 160);
  await expect(bar).toContainText("1 Selected");
  await phone.goto("/#/settings/general");
  await general.getByLabel("Swipe Right").selectOption("schedule");
  await close();
});

test("UX-75 Back closes an open task and stays on its list", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/upcoming");
  await phone.goto("/#/inbox");
  await Steps.capture(phone, "Open and go back");
  await phone.locator("main li.task", { hasText: "Open and go back" }).tap();
  const panel = phone.locator(".panel");
  await expect(panel).toContainText("Open and go back");
  await phone.goBack();
  await expect(panel).toHaveCount(0);
  await expect(phone).toHaveURL(/#\/inbox$/);
  await expect(phone.getByRole("heading", { name: "Inbox" })).toBeVisible();
  // Forward does not open it again, and the next task opened still closes with one Back.
  await phone.goForward();
  await expect(panel).toHaveCount(0);
  await phone.locator("main li.task", { hasText: "Open and go back" }).tap();
  await expect(panel).toContainText("Open and go back");
  await phone.goBack();
  await expect(panel).toHaveCount(0);
  await expect(phone).toHaveURL(/#\/inbox$/);
  // A link followed with it open leaves it open; closed after that, Back does not open it again.
  await phone.locator("main li.task", { hasText: "Open and go back" }).tap();
  await phone.evaluate(() => {
    window.location.hash = "#/today";
  });
  await expect(phone).toHaveURL(/#\/today$/);
  await expect(panel).toContainText("Open and go back");
  await panel.getByRole("button", { name: "Close" }).first().click();
  await phone.goBack();
  await expect(phone).toHaveURL(/#\/inbox$/);
  await expect(panel).toHaveCount(0);

  // Closed with its button, it leaves nothing behind for Back to do.
  await phone.locator("main li.task", { hasText: "Open and go back" }).tap();
  await panel.getByRole("button", { name: "Close" }).first().click();
  await expect(panel).toHaveCount(0);
  await phone.goBack();
  await expect(phone).toHaveURL(/#\/upcoming$/);
  await close();
});

test("UX-76 a new task is added with a button, and the panel can stay open for the next", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.keyboard.press("q");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const line = dialog.getByRole("textbox", { name: "New Task" });
  await line.fill("Added by button");
  await dialog.getByRole("button", { name: "Add Task" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.locator("main li.task", { hasText: "Added by button" }),
  ).toHaveCount(1);

  await page.keyboard.press("q");
  await dialog.getByRole("button", { name: "Keep Open" }).click();
  await line.fill("First of two");
  await dialog.getByRole("button", { name: "Add Task" }).click();
  await expect(line).toHaveValue("#Inbox ");
  await expect(line).toBeFocused();
  await line.fill("Second of two");
  await line.press("Enter");
  await expect(line).toHaveValue("#Inbox ");
  await expect(dialog).toBeVisible();
  for (const title of ["First of two", "Second of two"]) {
    await expect(page.locator("main li.task", { hasText: title })).toHaveCount(
      1,
    );
  }
  await dialog.getByRole("button", { name: "Close" }).click();
  // The choice is remembered on this device.
  await page.keyboard.press("q");
  await expect(
    dialog.getByRole("button", { name: "Keep Open" }),
  ).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Keep Open" }).click();
  await dialog.getByRole("button", { name: "Close" }).click();
  await Steps.synced(page);
});

test("UX-77 a task edited as text is saved with a button", async ({ page }) => {
  await Accounts.signIn(page);
  await Steps.capture(page, "Edit me as text");
  await Steps.open(
    page.locator("main li.task", { hasText: "Edit me as text" }),
  );
  const panel = page.locator(".panel");
  await panel.getByRole("button", { name: "More for This Task" }).click();
  await panel.getByRole("button", { name: "Edit as text" }).click();
  const line = panel.getByRole("textbox", { name: "Task Line" });
  await line.fill("Edited as text p2");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(line).toHaveCount(0);
  await expect(
    page.locator("main li.task", { hasText: "Edited as text" }),
  ).toHaveClass(/prio-2/);
  // Cancel leaves it as it was.
  await panel.getByRole("button", { name: "More for This Task" }).click();
  await panel.getByRole("button", { name: "Edit as text" }).click();
  await line.fill("Not this");
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(line).toHaveCount(0);
  await expect(
    page.locator("main li.task", { hasText: "Edited as text" }),
  ).toHaveCount(1);
  await Steps.synced(page);
});

test("UX-78 the mark leads home, the menu leaves the bar in place, and search marks its choice with a fill", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/upcoming");
  await phone.getByRole("button", { name: "Menu" }).click();
  await phone.getByRole("link", { name: "Waymark" }).click();
  await expect(phone).toHaveURL(/#\/today$/);

  const bar = phone.getByRole("navigation", { name: "Quick Access" });
  const before = await bar.boundingBox();
  await phone.getByRole("button", { name: "Menu" }).click();
  expect((await bar.boundingBox())?.y).toBe(before?.y);
  await phone.getByRole("button", { name: "Menu" }).click();

  await phone.getByRole("button", { name: "Search" }).click();
  const choice = phone.locator(".palette li button.active");
  await expect(choice).toHaveCount(1);
  const looks = await choice.evaluate((one) => {
    const { boxShadow, backgroundColor } = getComputedStyle(one);
    const { backgroundColor: other } = getComputedStyle(
      document.querySelector(".palette li button:not(.active)") ?? one,
    );
    return { boxShadow, backgroundColor, other };
  });
  expect(looks.boxShadow).toBe("none");
  expect(looks.backgroundColor).not.toBe(looks.other);
  await phone.keyboard.press("Escape");
  await close();
});

test("UX-79 days are the account's on a device in another time zone", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const zone = await page.evaluate(
    () => new Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const dayIn = (timeZone: string): string =>
    new Date().toLocaleDateString("en-CA", { timeZone });
  // These two are never on the same day, so one of them is on another day than the account.
  const away =
    dayIn("Pacific/Kiritimati") === dayIn(zone)
      ? "Pacific/Pago_Pago"
      : "Pacific/Kiritimati";
  const context = await browser.newContext({ timezoneId: away });
  const abroad = await context.newPage();
  await Accounts.signIn(abroad);
  await Steps.capture(abroad, "Call the hotel today");
  await Steps.synced(abroad);
  const label = (at: Page): Locator =>
    at.locator("li.task", { hasText: "Call the hotel" }).locator(".due");
  await expect(label(abroad)).toHaveText(/Today/);
  await page.reload();
  await expect(label(page)).toHaveText(/Today/);

  await abroad.goto("/#/query/created%3A%20today%20%26%20due%3A%20today");
  await expect(
    abroad.locator("li.task", { hasText: "Call the hotel" }),
  ).toBeVisible();
  await context.close();
});

test("UX-85 the sidebar holds what is chosen for it, and Manage holds everything", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Lodger");
  const nav = (name: string): Locator =>
    guest.getByRole("navigation", { name, exact: true });
  await expect(nav("Main").getByRole("link")).toHaveText([
    /Inbox/,
    /Today/,
    /Upcoming/,
    /Everything/,
    /Manage/,
  ]);
  await expect(nav("Projects")).toBeVisible();
  for (const part of ["Labels", "Filters", "Library"]) {
    await expect(nav(part)).toHaveCount(0);
  }

  await Steps.blur(guest);
  await guest.keyboard.press("g");
  await guest.keyboard.press("m");
  const manage = guest.getByRole("main", { name: "Manage" });
  const inSidebar = manage.getByRole("checkbox", { name: "Show in Sidebar" });
  for (const part of ["Filters", "Library", "Projects", "Labels"]) {
    await manage.getByRole("link", { name: part, exact: true }).click();
    await expect(manage.getByRole("region", { name: part })).toBeVisible();
    await expect(inSidebar).toBeVisible();
  }
  await manage.getByRole("button", { name: "New Label" }).click();
  await guest.getByRole("textbox", { name: "New Label" }).fill("attic");
  await guest.keyboard.press("Enter");
  await expect(manage.getByRole("link", { name: "@attic" })).toBeVisible();
  await expect(nav("Labels")).toHaveCount(0);
  await inSidebar.check();
  await expect(
    nav("Labels").getByRole("link", { name: "@attic" }),
  ).toBeVisible();
  await manage.getByRole("link", { name: "Projects", exact: true }).click();
  await inSidebar.uncheck();
  await expect(nav("Projects")).toHaveCount(0);
  await Steps.synced(guest);
  // The address it had before still leads there.
  await guest.goto("/#/browse");
  await guest.reload();
  await expect(manage).toBeVisible();
  await expect(nav("Labels")).toBeVisible();
  await expect(nav("Projects")).toHaveCount(0);
  await context.close();
});

test("UX-87 Everything lists every open task under its project", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Lantern Walk");
  await Steps.capture(page, "Trim the wicks");
  await page.goto("/#/inbox");
  await Steps.capture(page, "Buy matches someday");
  await Steps.blur(page);
  await page.keyboard.press("g");
  await page.keyboard.press("e");
  await expect(
    page.getByRole("heading", { level: 1, name: "Everything" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Lantern Walk" })
      .locator("li.task", { hasText: "Trim the wicks" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Inbox" })
      .locator("li.task", { hasText: "Buy matches" }),
  ).toBeVisible();
});

test("UX-88 tasks are put in a project or a filter by dropping them on it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  // Tall enough that the sidebar never scrolls under a task on its way.
  await page.setViewportSize({ width: 1280, height: 2400 });
  await Doings.newFilter(page, "Harbor Errands", "@harbor & p2");
  await Doings.newFilter(page, "Harbor Late", "overdue");
  await Steps.newProject(page, "Quay");
  await page.goto("/#/inbox");
  await Steps.capture(page, "Coil the lines");
  await Steps.capture(page, "Scrub the deck");
  const row = (title: string): Locator =>
    page.locator("li.task", { hasText: title });
  const place = (list: string, name: string): Locator =>
    page
      .getByRole("navigation", { name: list })
      .getByRole("link", { name, exact: true });
  await row("Coil the lines")
    .locator(".task-body")
    .dragTo(place("Filters", "Harbor Errands"));
  await expect(page.locator(".toast")).toContainText("Moved to Harbor Errands");
  await expect(row("Coil the lines")).toHaveClass(/prio-2/);
  await expect(row("Coil the lines").locator(".label")).toHaveText("@harbor");

  // What cannot be made true of a task is said, and changes nothing.
  await row("Scrub the deck")
    .locator(".task-body")
    .dragTo(place("Filters", "Harbor Late"));
  await expect(page.locator(".toast")).toContainText("cannot be set");
  await expect(row("Scrub the deck").locator(".task-meta")).toHaveCount(0);

  // From the filter on to a project.
  await place("Filters", "Harbor Errands").click();
  await row("Coil the lines")
    .locator(".task-body")
    .dragTo(place("Projects", "Quay"));
  await expect(page.locator(".toast")).toContainText("Moved to Quay");
  await expect(row("Coil the lines").locator(".project-name")).toHaveText(
    "Project Quay",
  );

  // Without a mouse, the bar for selected tasks moves them to the same places.
  await page.goto("/#/inbox");
  await Steps.light(row("Scrub the deck"));
  await page.keyboard.press("x");
  const bar = page.getByRole("toolbar", { name: "Bulk Actions" });
  await bar.getByRole("button", { name: "Edit" }).click();
  await bar.getByRole("button", { name: "Move to…" }).click();
  await expect(bar.getByRole("button", { name: "Harbor Late" })).toHaveCount(0);
  await bar.getByRole("button", { name: "Harbor Errands" }).click();
  await expect(row("Scrub the deck").locator(".label")).toHaveText("@harbor");
});

test("UX-89 projects, labels, and filters are put in order by hand", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  for (const name of ["Knot One", "Knot Two", "Knot Three"]) {
    await Steps.newProject(page, name);
  }
  const projects = page.getByRole("navigation", { name: "Projects" });
  const knots = (at: Locator): Locator =>
    at.getByRole("link", { name: /^Knot/ });
  await projects
    .getByRole("link", { name: "Knot Three" })
    .dragTo(projects.getByRole("link", { name: "Knot One" }), {
      targetPosition: { x: 40, y: 4 },
    });
  await expect(knots(projects)).toHaveText([
    "Knot Three",
    "Knot One",
    "Knot Two",
  ]);
  await Steps.synced(page);

  // On a phone, by the grip on the Manage page.
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/manage");
  const list = phone
    .getByRole("main", { name: "Manage" })
    .getByRole("region", { name: "Projects" });
  const grip = list.getByRole("button", { name: "Move Knot Three" });
  await grip.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  await Finger.carry(
    phone,
    grip,
    list.getByRole("link", { name: "Knot Two" }),
    0.8,
  );
  await expect(knots(list)).toHaveText(["Knot One", "Knot Two", "Knot Three"]);
  await close();

  // And by keyboard.
  await page.goto("/#/manage");
  const manage = page
    .getByRole("main", { name: "Manage" })
    .getByRole("region", { name: "Projects" });
  await manage.getByRole("button", { name: "Move Knot Two" }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(knots(manage)).toHaveText([
    "Knot Two",
    "Knot One",
    "Knot Three",
  ]);
  await expect(
    manage.getByRole("button", { name: "Move Knot Two" }),
  ).toBeFocused();
});

test("UX-90 a right click, or a held finger, opens the menu of a place", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Doings.newFilter(page, "Lamp Oil", "@lampoil");
  await Steps.newProject(page, "Lamp Room");
  await page.goto("/#/inbox");
  const filters = page.getByRole("navigation", { name: "Filters" });
  await filters.getByRole("link", { name: "Lamp Oil" }).click({
    button: "right",
  });
  const menu = Doings.menuOf(page, "Place");
  await menu.getByRole("button", { name: "Rename" }).click();
  await menu.getByRole("textbox", { name: "Rename" }).fill("Lamp Wicks");
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await filters.getByRole("link", { name: "Lamp Wicks" }).click({
    button: "right",
  });
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // Deleting something that is not on screen leaves the view as it is.
  await filters.getByRole("link", { name: "Lamp Wicks" }).click({
    button: "right",
  });
  await menu.getByRole("button", { name: "Delete filter" }).click();
  await Steps.confirmDelete(page, "Lamp Wicks");
  await expect(filters.getByRole("link", { name: "Lamp Wicks" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Inbox" }),
  ).toBeVisible();
  await Steps.synced(page);

  // On a phone, with a finger.
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/manage");
  const projects = phone
    .getByRole("main", { name: "Manage" })
    .getByRole("region", { name: "Projects" });
  await Finger.hold(phone, projects.getByRole("link", { name: "Lamp Room" }));
  await Doings.menuOf(phone, "Place")
    .getByRole("button", { name: "Archive" })
    .click();
  await expect(
    phone
      .getByRole("list", { name: "Archived Projects" })
      .getByRole("link", { name: "Lamp Room" }),
  ).toBeVisible();
  await expect(phone).toHaveURL(/manage/);
  await close();
});

test("UX-91 a section is renamed by its name, dragged by it, and has a menu", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Boat House");
  for (const name of ["Hull", "Mast", "Sails"]) {
    await Steps.pressMore(page, "Add section");
    await page.getByRole("textbox", { name: "Add section" }).fill(name);
    await page.keyboard.press("Enter");
  }
  const main = page.getByRole("main", { name: "Boat House" });
  const names = main.locator(".heading-name");
  await expect(names).toHaveText(["Hull", "Mast", "Sails"]);
  await main.getByRole("button", { name: "Mast", exact: true }).click();
  await main.getByRole("textbox", { name: "Section Name" }).fill("Masts");
  await page.keyboard.press("Enter");
  await expect(names).toHaveText(["Hull", "Masts", "Sails"]);
  await expect(main.getByRole("heading", { name: "Masts" })).toBeFocused();

  await main
    .getByRole("button", { name: "Sails", exact: true })
    .dragTo(main.getByRole("region", { name: "Hull" }), {
      targetPosition: { x: 60, y: 6 },
    });
  await expect(names).toHaveText(["Sails", "Hull", "Masts"]);

  // The same without dragging, for a finger or the keyboard.
  await main.getByRole("button", { name: "More for Sails" }).click();
  await main.getByRole("button", { name: "Move down" }).click();
  await expect(names).toHaveText(["Hull", "Sails", "Masts"]);

  await main
    .getByRole("button", { name: "Hull", exact: true })
    .click({ button: "right" });
  await Doings.menuOf(page, "Section")
    .getByRole("button", { name: "Delete section" })
    .click();
  await Steps.confirmDelete(page, "Hull");
  await expect(names).toHaveText(["Sails", "Masts"]);
});

test("UX-92 a label is renamed and deleted along with its name on tasks", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  await Steps.capture(page, "Oil the hinges @squeaky");
  await Steps.capture(page, "Wax the runners @smooth");
  const task = page.locator("main li.task", { hasText: "Oil the hinges" });
  await page.goto("/#/manage/labels");
  const labels = page
    .getByRole("main", { name: "Manage" })
    .getByRole("region", { name: "Labels" });
  await labels.getByRole("link", { name: "@squeaky" }).click();
  // Two labels cannot have one name.
  await Steps.pressMore(page, "Rename");
  await page.getByRole("textbox", { name: "Rename" }).fill("Smooth");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText("already a label");
  await expect(page.getByRole("button", { name: "Rename" })).toBeFocused();
  await page.keyboard.press("Escape");

  await Steps.pressMore(page, "Rename");
  await page.getByRole("textbox", { name: "Rename" }).fill("creaky");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "@creaky" }),
  ).toBeVisible();
  await expect(task).toContainText("@creaky");

  await Steps.pressMore(page, "Delete label");
  await Steps.confirmDelete(page, "@creaky");
  await expect(
    page.getByRole("heading", { level: 1, name: "Inbox" }),
  ).toBeVisible();
  await expect(task).toHaveCount(1);
  await expect(task).not.toContainText("@");
  // One press brings back the label and its tasks' names for it.
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(task).toContainText("@creaky");
});

test("UX-93 a right click on a task changes it, or all the selected ones", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Net Loft");
  await Steps.capture(page, "Mend the net");
  await Steps.capture(page, "Coil the rope");
  const row = (title: string): Locator =>
    page.locator("main li.task", { hasText: title });
  const menu = Doings.menuOf(page, "Task");
  await row("Mend the net").click({ button: "right" });
  await menu.getByRole("button", { name: "Do tomorrow" }).click();
  await expect(menu).toHaveCount(0);
  await expect(row("Mend the net")).toContainText("Tomorrow");
  await expect(row("Coil the rope")).not.toContainText("Tomorrow");

  await row("Mend the net")
    .locator(".task-body")
    .click({ modifiers: ["Control"] });
  await row("Coil the rope")
    .locator(".task-body")
    .click({ modifiers: ["Control"] });
  await row("Coil the rope").click({ button: "right" });
  await expect(menu).toContainText("2 Selected");
  await menu.getByRole("button", { name: "Priority 1" }).click();
  await expect(page.locator("main li.task.prio-1")).toHaveCount(2);

  // By keyboard: its key, then the arrows.
  await row("Mend the net").locator(".task-body").focus();
  await page.keyboard.press(".");
  await page.keyboard.press("ArrowDown");
  await expect(
    menu.getByRole("button", { name: "Complete", exact: true }),
  ).toBeFocused();
  // Asked for again elsewhere, it still gives the focus back to where it was.
  await page
    .getByRole("navigation", { name: "Projects" })
    .getByRole("link", { name: "Net Loft" })
    .dispatchEvent("contextmenu", { clientX: 90, clientY: 200 });
  await expect(Doings.menuOf(page, "Place")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(row("Mend the net").locator(".task-body")).toBeFocused();
});

test("UX-94 what moves slides to its new place, unless animations are off", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Ebb Chart");
  for (const title of ["Low water", "High water", "Slack water"]) {
    await Steps.capture(page, title);
  }
  const main = page.getByRole("main", { name: "Ebb Chart" });
  const rows = main.locator("li.task");
  // Every slide that starts from here on, by what slides.
  await page.evaluate(() => {
    const slid: string[] = [];
    const animate = Reflect.get<Element, "animate">(
      Element.prototype,
      "animate",
    );
    Element.prototype.animate = function (frames, options) {
      if (JSON.stringify(frames).includes("translate(")) {
        slid.push(this.querySelector(".task-title")?.textContent ?? "");
      }
      return animate.call(this, frames, options);
    };
    Object.assign(window, { slid });
  });
  const slid = async (): Promise<unknown> =>
    page.evaluate(() => Reflect.get(window, "slid") as unknown);
  const toTop = async (from: number): Promise<void> => {
    await rows.nth(from).dragTo(rows.first(), {
      targetPosition: { x: 60, y: 3 },
    });
  };
  await toTop(2);
  await expect(rows.first()).toContainText("Slack water");
  await expect.poll(slid).toEqual(["Slack water", "Low water", "High water"]);
  // A row that still slides is not where it is taken from.
  await expect
    .poll(async () => page.evaluate(() => document.getAnimations().length))
    .toBe(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await toTop(2);
  await expect(rows.first()).toContainText("High water");
  expect(await slid()).toHaveLength(3);
});

test("UX-95 tasks outside every section have a heading, and counts leave out sub-tasks", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Orchard Wall");
  await Steps.capture(page, "Measure the wall");
  await expect(page.getByText("No Section")).toHaveCount(0);
  await Steps.pressMore(page, "Add section");
  await page.keyboard.type("Trellis");
  await page.keyboard.press("Enter");
  const loose = page.getByRole("region", { name: "No Section" });
  await expect(loose.getByRole("heading")).toHaveText("No Section1");
  await Steps.open(page.locator("li.task", { hasText: "Measure the wall" }));
  await page.getByRole("button", { name: "Add a sub-task" }).click();
  await page.keyboard.type("Find the tape");
  await page.keyboard.press("Enter");
  await expect(loose.locator("li.task")).toHaveCount(2);
  await expect(loose.getByRole("heading")).toHaveText("No Section1");
  await expect(page.locator(".view-header .count")).toHaveText("1");

  // Sorted, sub-tasks stand by themselves in the list, but still do not count.
  await page.getByRole("button", { name: "Display" }).click();
  await page.getByRole("combobox", { name: "Sort By" }).selectOption("name");
  await page.keyboard.press("Escape");
  await expect(loose.getByRole("heading")).toHaveText("No Section1");
  await page.getByRole("button", { name: "Display" }).click();
  await page.getByRole("combobox", { name: "Layout" }).selectOption("Table");
  await page.keyboard.press("Escape");
  await expect(page.locator(".table-group")).toHaveText(/No Section\s*1/);
});

test("UX-96 leaving an add line puts what is below it back where it was", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Boot Room");
  for (const name of ["Shelves", "Hooks"]) {
    await Steps.pressMore(page, "Add section");
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("region", { name })).toBeVisible();
  }
  const below = page.getByRole("region", { name: "Hooks" });
  const topOf = async (): Promise<number> =>
    Math.round((await below.boundingBox())?.y ?? 0);
  const before = await topOf();
  const opens = page.getByRole("button", { name: "Add Task to Shelves" });
  await opens.click();
  const legend = page.getByRole("group", { name: "New Task Details" });
  await expect(legend).toHaveCount(1);
  expect(await topOf()).toBeGreaterThan(before);

  // The press that leaves the line does what it was aimed at, though the page moves after it.
  await below.getByRole("button", { name: "Add Task to Hooks" }).click();
  await expect(
    page.getByRole("textbox", { name: "New Task in Hooks" }),
  ).toBeFocused();
  await expect(opens).toBeVisible();
  expect(await topOf()).toBe(before);

  // What was typed keeps its line, without the fields.
  await page.keyboard.type("Brass, four of them");
  await Steps.blur(page);
  await expect(legend).toHaveCount(0);
  await expect(
    page.getByRole("textbox", { name: "New Task in Hooks" }),
  ).toHaveValue("Brass, four of them");
});

test("UX-97 T edits the selected task as text, its description next", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Glass House");
  await Steps.capture(page, "Wash the panes p2 @chores");
  await Steps.capture(page, "Oil the hinges");
  await Steps.blur(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("t");
  const panel = page.getByRole("complementary", { name: "Task Details" });
  const line = panel.getByRole("textbox", { name: "Task Line" });
  await expect(line).toBeFocused();
  await expect(line).toHaveValue(/^Wash the panes/);

  // The arrows are the line's, on its buttons too, and never go to the list.
  await page.keyboard.press("ArrowDown");
  await expect(line).toBeFocused();
  await line.press("Tab");
  const about = panel.getByRole("textbox", { name: "Description" });
  await expect(about).toBeFocused();
  await page.keyboard.type("Warm water only");
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowDown");
  await expect(line).toHaveValue(/^Wash the panes/);

  await about.press("Control+Enter");
  await expect(line).toHaveCount(0);
  const row = page.locator(".view li.task", { hasText: "Wash the panes" });
  await expect(row).toContainText("Warm water only");
  await expect(row).toContainText("@chores");

  // What is typed is still there after a look at another task.
  await Steps.blur(page);
  await Steps.open(row);
  await page.keyboard.press("t");
  await line.press("Tab");
  await about.fill("Cold water");
  const other = page.locator(".view li.task", { hasText: "Oil the hinges" });
  await Steps.open(other);
  await expect(line).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Wash the panes");
  await page
    .getByRole("button", { name: "Wash the panes Glass House" })
    .click();
  await expect(about).toHaveValue("Cold water");
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(line).toHaveCount(0);
  await expect(row).toContainText("Warm water only");
});

test("UX-98 the keys scroll the list after a search, and open and walk its menus", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.setViewportSize({ width: 1280, height: 420 });
  await Steps.newProject(page, "Seed Drawer");
  for (const name of ["Beans", "Chard", "Dill", "Endive", "Fennel"]) {
    await Steps.capture(page, `Sow ${name}`);
  }
  await page.goto("/#/today");
  // Until then, the line of the project before has the focus, and would get it back.
  await expect(
    page.getByRole("heading", { level: 1, name: "Today" }),
  ).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Seed Drawer");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Seed Drawer" }),
  ).toBeVisible();
  const scrolled = async (): Promise<number> =>
    page.evaluate(() => document.querySelector("main.view")?.scrollTop ?? 0);
  await expect(page.getByText("Sow Fennel")).toBeAttached();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // To the last task, and from there on to the end of the page.
  await page.keyboard.press("PageDown");
  await expect(
    page.locator("li.task.selected", { hasText: "Sow Fennel" }),
  ).toBeVisible();
  await page.keyboard.press("PageDown");
  await expect.poll(scrolled).toBeGreaterThan(0);
  await page.keyboard.press("PageUp");
  await expect(
    page.locator("li.task.selected", { hasText: "Sow Beans" }),
  ).toBeVisible();
  await page.keyboard.press("Home");
  await expect.poll(scrolled).toBe(0);

  await page.keyboard.press("m");
  await expect(
    page.getByRole("button", { name: "Favorite", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const home = page.getByRole("button", { name: "Set as home" });
  await expect(home).toBeFocused();
  // A closed menu gives the focus back to its button a moment later.
  const close = async (card: Locator): Promise<void> => {
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(page.locator("button:focus")).toHaveCount(1);
    await Steps.blur(page);
  };
  await close(home);
  await page.keyboard.press("v");
  const display = page.getByRole("group", { name: "Display Options" });
  await expect(display).toBeVisible();
  await close(display);
  await expect(page.locator(".view [aria-current=true]")).toHaveCount(1);
  await page.keyboard.press(".");
  const menu = page.getByRole("group", { name: "Task", exact: true });
  await expect(menu).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(menu.getByRole("button", { name: "Delete" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("li.task", { hasText: "Sow Beans" })).toHaveCount(
    0,
  );

  // What has the focus comes before what is selected elsewhere.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("x");
  await page
    .getByRole("navigation", { name: "Projects" })
    .getByRole("link", { name: "Seed Drawer" })
    .focus();
  await page.keyboard.press(".");
  await expect(page.getByRole("group", { name: "Place" })).toBeVisible();
  await expect(menu).toHaveCount(0);
});

test("UX-99 a project can be made inside another, moved into it, and out again", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Cellar");
  await Steps.pressMore(page, "Add a sub-project");
  await page.keyboard.type("Wine Rack");
  await page.keyboard.press("Enter");
  const projects = page.getByRole("navigation", { name: "Projects" });
  const left = async (name: string): Promise<number> =>
    page
      .getByRole("navigation", { name: "Projects" })
      .getByRole("link", { name, exact: true })
      .evaluate((link) =>
        Number.parseFloat(getComputedStyle(link).paddingLeft),
      );
  await expect(projects.getByRole("link", { name: "Wine Rack" })).toBeVisible();
  expect(await left("Wine Rack")).toBeGreaterThan(await left("Cellar"));

  await projects.getByRole("link", { name: "Wine Rack" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Wine Rack" }),
  ).toBeVisible();
  await Steps.capture(page, "Turn the bottles");
  await page.goto(`/#/query/${encodeURIComponent("##Cellar")}`);
  await expect(page.locator("li.task")).toHaveText(/Turn the bottles/);

  await projects.getByRole("link", { name: "Wine Rack" }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("combobox", { name: "Parent" }).selectOption("");
  await expect.poll(async () => left("Wine Rack")).toBe(await left("Cellar"));
});

test("UX-101 places are favorites by their star, and several change at once", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  await Steps.capture(page, "Polish the brass @jib @boom @mast");
  await page.goto("/#/manage/labels");
  const { list, row } = Doings.managed(page, "Labels");
  const favorites = page.getByRole("navigation", { name: "Favorites" });
  const star = row("@jib").getByRole("button", { name: "Favorite @jib" });
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await expect(favorites.getByRole("link", { name: "@jib" })).toBeVisible();

  await row("@jib").getByRole("checkbox").check();
  await row("@boom").getByRole("checkbox").check();
  await expect(list.getByText("2 selected")).toBeVisible();
  const bulk = list.getByRole("group", { name: "Bulk Actions" });
  await bulk.getByRole("button", { name: "Favorite", exact: true }).click();
  await expect(favorites.getByRole("link", { name: "@boom" })).toBeVisible();
  await bulk.getByRole("button", { name: "Unfavorite" }).click();
  await expect(favorites.getByRole("link", { name: "@boom" })).toHaveCount(0);
  await expect(favorites.getByRole("link", { name: "@jib" })).toHaveCount(0);

  // Both leave the task that had them, and one press brings both back.
  await bulk.getByRole("button", { name: "Delete" }).click();
  await Steps.confirmDelete(page, "2 labels");
  await expect(row("@jib")).toHaveCount(0);
  await expect(row("@boom")).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Deleted 2 labels");
  await page.goto("/#/inbox");
  const task = page.locator("li.task", { hasText: "Polish the brass" });
  await expect(task.locator(".label")).toHaveText(["@mast"]);
  await page.goto("/#/manage/labels");
  await Steps.blur(page);
  await page.keyboard.press("Control+z");
  await expect(row("@jib")).toBeVisible();
  await expect(row("@boom")).toBeVisible();

  // What the search hides is left alone.
  await list.getByRole("searchbox", { name: "Find in Labels" }).fill("mast");
  await list.getByRole("checkbox", { name: "Select All" }).check();
  await expect(list.getByText("1 selected")).toBeVisible();
  await Steps.synced(page);

  // The same with a finger.
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/manage/labels");
  const small = Doings.managed(phone, "Labels");
  await small.row("@mast").getByRole("checkbox").tap();
  await small.row("@mast").getByRole("button", { name: /^More/ }).tap();
  await expect(
    phone
      .getByRole("group", { name: "Place" })
      .getByRole("button", { name: "Delete label" }),
  ).toBeVisible();
  await phone.keyboard.press("Escape");
  await small.list.getByRole("button", { name: "Delete" }).tap();
  await Steps.confirmDelete(phone, "@mast");
  await expect(small.row("@mast")).toHaveCount(0);
  await close();
});

test("UX-102 projects, labels, and filters are managed with the keyboard alone", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.blur(page);
  const command = async (name: string): Promise<void> => {
    await page.keyboard.press("Control+k");
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
  };
  await command("New Project");
  const field = page.getByRole("textbox", { name: "New Project" });
  await expect(field).toBeFocused();
  await page.keyboard.type("Capstan");
  await page.keyboard.press("Enter");
  // Ready for the next one, and Back does not open the field again.
  await expect(
    page.getByRole("main").getByRole("button", { name: "New Project" }),
  ).toBeFocused();
  await expect(page).toHaveURL(/#\/manage\/projects$/);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Windlass");
  await page.keyboard.press("Enter");
  const { list, names, row } = Doings.managed(page, "Projects");
  // Archived projects stand under these, in a list of their own.
  const own = list
    .getByRole("list", { name: "Projects", exact: true })
    .getByRole("link");
  await expect(row("Windlass")).toBeVisible();

  await list.getByRole("searchbox").focus();
  await page.keyboard.type("Windlass");
  await expect(names).toHaveText(["Windlass"]);
  await Steps.blur(page);
  await page.keyboard.press("ArrowDown");
  await expect(names.first()).toBeFocused();
  await page.keyboard.press("F2");
  await page.keyboard.type("Windlass Crew");
  await page.keyboard.press("Enter");
  await expect(names).toHaveText(["Windlass Crew"]);
  await expect(names.first()).toBeFocused();
  await page.keyboard.press("f");
  await expect(
    row("Windlass Crew").getByRole("button", { name: /^Favorite/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("x");
  await expect(list.getByText("1 selected")).toBeVisible();
  await page.keyboard.press(".");
  await expect(page.getByRole("group", { name: "Place" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(names.first()).toBeFocused();
  // A new name that the search does not find leaves the keys at the search.
  await page.keyboard.press("F2");
  await page.keyboard.type("Bollard");
  await page.keyboard.press("Enter");
  await expect(names).toHaveCount(0);
  await expect(list.getByRole("searchbox")).toBeFocused();
  await list.getByRole("searchbox").fill("Bollard");
  await names.first().focus();
  await page.keyboard.press("F2");
  await page.keyboard.type("Windlass Crew");
  await page.keyboard.press("Enter");
  await list.getByRole("searchbox").fill("");
  await names.filter({ hasText: "Windlass Crew" }).focus();
  // What is inside a deleted project goes too, so the keys go on to the row after both.
  await page.keyboard.press(".");
  await page
    .getByRole("group", { name: "Place" })
    .getByText("Add a sub-project")
    .click();
  await page.keyboard.type("Winch");
  await page.keyboard.press("Enter");
  await expect(row("Winch")).toBeVisible();
  await names.filter({ hasText: "Windlass Crew" }).focus();
  await page.keyboard.press("Control+ArrowUp");
  await expect(own.last()).toHaveText("Capstan");
  // Escape keeps it, and the keys stay on it.
  await page.keyboard.press("Delete");
  const question = page.getByRole("dialog", { name: "Delete Windlass Crew?" });
  await expect(question).toContainText("also deletes 1 project");
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(names.filter({ hasText: "Windlass Crew" })).toBeFocused();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Enter");
  await expect(row("Windlass Crew")).toHaveCount(0);
  await expect(row("Winch")).toHaveCount(0);
  await expect(own.last()).toBeFocused();

  await command("New Label");
  await expect(page.getByRole("textbox", { name: "New Label" })).toBeFocused();
  await page.keyboard.press("Escape");
  await command("New Filter");
  await expect(
    page.getByRole("textbox", { name: "Filter Name" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/manage\/filters$/);
});

test("UX-103 a long list scrolls under the tools that change it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.setViewportSize({ width: 1280, height: 420 });
  await page.goto("/#/manage/projects");
  const { list, names } = Doings.managed(page, "Projects");
  await names.last().scrollIntoViewIfNeeded();
  await expect(names.last()).toBeInViewport();
  await expect(list.getByRole("searchbox")).toBeInViewport();
  await expect(
    list.getByRole("checkbox", { name: "Show in Sidebar" }),
  ).toBeInViewport();
  await names.last().focus();
  await page.keyboard.press("x");
  await expect(list.getByRole("button", { name: "Delete" })).toBeInViewport();
  // Going up by key, a row never stops behind the tools.
  const tools = await list.locator(".manage-top").boundingBox();
  for (let step = 0; step < 8; step += 1) {
    await page.keyboard.press("k");
    const at = await page.locator(".manage-row > a:focus").boundingBox();
    expect(at?.y).toBeGreaterThanOrEqual(
      (tools?.y ?? 0) + (tools?.height ?? 0) - 1,
    );
  }
});

test("UX-104 one Date field holds the day, time, duration, and how a task repeats", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  await Steps.capture(page, "Wind the clock");
  const row = page.locator("li.task", { hasText: "Wind the clock" });
  await Steps.open(row);
  const panel = page.getByRole("complementary", { name: "Task Details" });
  const field = panel.getByRole("button", { name: /^Date:/ });
  await field.click();
  const card = panel.getByRole("group", { name: "Pick a Date" });
  const repeat = card.getByLabel("Repeat", { exact: true });
  // A time needs a day, and a duration needs a time.
  await expect(card.getByLabel("Time")).toHaveCount(0);
  await card.getByRole("textbox", { name: "Type a Date" }).fill("jan 27 2031");
  await page.keyboard.press("Enter");
  await field.click();
  await expect(card.getByLabel("Duration")).toHaveCount(0);
  await card.getByLabel("Time").fill("09:00");
  await card.getByLabel("Duration").selectOption("45 minutes");
  await repeat.selectOption("Every week on Monday");
  await expect(field).toContainText("9am, 45 minutes, every week on Monday");

  await repeat.selectOption("Custom");
  const custom = card.getByRole("group", { name: "Custom Repeat" });
  await custom.getByLabel("Repeat Every").fill("2");
  await custom.getByRole("button", { name: "Friday" }).click();
  await expect(field).toContainText("every 2 weeks on Monday and Friday");
  await custom.getByLabel("Unit").selectOption("month");
  await custom.getByLabel("Day of the Month").selectOption("The 4th Monday");
  await custom.getByLabel("Repeat Until").fill("2032-01-01");
  await expect(field).toContainText(
    "every 2 months on the 4th Monday until Jan 1, 2032",
  );
  // What cannot be is not taken: no gap at all, or an end before the start.
  const gap = custom.getByLabel("Repeat Every");
  await gap.fill("0");
  await gap.press("Tab");
  await expect(gap).toHaveValue("2");
  await card.getByRole("button", { name: "Done", exact: true }).click();
  await expect(card).toHaveCount(0);
  await expect(row.locator(".due")).toContainText("Repeats");

  // For several tasks, a custom repeat is put together before it is set.
  await Steps.capture(page, "Oil the hands jan 5 2031");
  await Steps.capture(page, "Dust the case jan 5 2031");
  const bar = page.getByRole("toolbar", { name: "Bulk Actions" });
  for (const title of ["Oil the hands", "Dust the case"]) {
    await page
      .locator("li.task", { hasText: title })
      .locator(".task-body")
      .click({ modifiers: ["Shift"] });
    await expect(bar).toBeVisible();
  }
  await bar.getByRole("button", { name: "Edit" }).click();
  await bar.getByRole("button", { name: "Schedule…" }).click();
  await bar.getByLabel("Repeat", { exact: true }).selectOption("Custom");
  await bar.getByLabel("Unit").selectOption("month");
  await bar.getByLabel("Repeat Every").fill("3");
  await expect(bar).toContainText("2 Selected");
  await bar.getByRole("button", { name: "Set Repeat" }).click();
  await expect(bar).toHaveCount(0);
  await Steps.open(page.locator("li.task", { hasText: "Dust the case" }));
  await expect(field).toContainText("every 3 months on the 5th");
  await Steps.synced(page);

  // Taken away again with a finger, which leaves the date.
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/inbox");
  await phone.getByText("Wind the clock").tap();
  await phone.getByRole("button", { name: /^Date:/ }).tap();
  await phone
    .getByLabel("Repeat", { exact: true })
    .selectOption("Does Not Repeat");
  await phone.getByRole("button", { name: "Done", exact: true }).tap();
  await expect(phone.getByRole("button", { name: /^Date:/ })).toContainText(
    "Jan 27, 2031, 9am, 45 minutes",
  );
  await expect(phone.getByRole("button", { name: /^Date:/ })).not.toContainText(
    "every",
  );
  await close();
});

test("UX-105 Security shows every device that is signed in, and signs any of them out", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Wren");
  const { phone } = await Doings.openPhone(browser, {
    name: "Wren",
    password: Accounts.guestPassword,
  });
  await Steps.capture(phone, "Kept on the phone");
  await Steps.synced(phone);
  await phone.context().setOffline(true);
  await Steps.capture(phone, "Never sent");

  const security = await Steps.openSettings(guest, "Security");
  const sessions = security.getByRole("table", { name: "Sessions" });
  const rows = sessions.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("This device");
  const other = rows.nth(1);
  await expect(other).toContainText("Chrome on Android");
  for (const fact of ["Signed In From", "Last Used From"]) {
    await expect(other.locator(`[data-name='${fact}']`)).toHaveText(
      "127.0.0.1",
    );
  }
  await expect(other.locator("[data-name='Ends']")).not.toBeEmpty();
  await other.getByRole("button", { name: /^Sign Out/ }).click();
  await Steps.confirm(guest, "Sign Out");
  await expect(rows).toHaveCount(1);
  await expect(
    security.getByRole("list", { name: "Recent Activity" }),
  ).toContainText("Device signed out");

  // The phone finds out by itself, and keeps only what it could not send.
  await phone.context().setOffline(false);
  await phone.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(phone.getByRole("button", { name: "Sign In" })).toBeVisible();
  const kept = await phone.evaluate(async () => {
    const [database] = await indexedDB.databases();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(database?.name ?? "");
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(new Error("Could not open the database"));
      };
    });
    const all = await Promise.all(
      [...db.objectStoreNames].map(
        async (name) =>
          new Promise<unknown>((resolve) => {
            const request = db.transaction(name).objectStore(name).getAll();
            request.onsuccess = () => {
              resolve(request.result);
            };
          }),
      ),
    );
    db.close();
    return JSON.stringify(all);
  });
  expect(kept).not.toContain("Kept on the phone");
  expect(kept).toContain("Never sent");
  await Accounts.signIn(phone, {
    name: "Wren",
    password: Accounts.guestPassword,
  });
  await expect(phone.getByText("Never sent")).toBeVisible();
  await expect(phone.getByText("Kept on the phone")).toBeVisible();
  await phone.context().close();
  await context.close();
});

test("UX-106 the password is changed with the keyboard alone, which signs out everywhere else", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Lark");
  const { phone, close } = await Doings.openPhone(browser, {
    name: "Lark",
    password: Accounts.guestPassword,
  });
  const security = await Steps.openSettings(guest, "Security");
  await security.getByRole("button", { name: "Change Password" }).focus();
  await guest.keyboard.press("Enter");
  await expect(security.getByLabel("Current Password")).toBeFocused();
  await guest.keyboard.press("Escape");
  await expect(security.getByLabel("Current Password")).toHaveCount(0);
  await security.getByRole("button", { name: "Change Password" }).click();

  const fill = async (current: string, next: string): Promise<void> => {
    await security.getByLabel("Current Password").fill(current);
    await security.getByLabel("New Password").fill(next);
    await guest.keyboard.press("Enter");
  };
  await fill("not the password", "marble kitchen satellite");
  await expect(security.getByRole("alert")).toContainText(
    "That is not your password",
  );
  await fill(Accounts.guestPassword, "passwordpassword");
  await expect(security.getByRole("alert")).toContainText("easy to guess");
  await fill(Accounts.guestPassword, "marble kitchen satellite");
  await expect(
    guest.getByText("Changed your password and signed out 1 other device"),
  ).toBeVisible();
  await expect(guest.getByRole("dialog")).toHaveCount(0);
  await guest.goto("/#/inbox");
  await Steps.capture(guest, "Still signed in");
  await Steps.synced(guest);

  await phone.evaluate(() => window.dispatchEvent(new Event("focus")));
  await phone.getByLabel("Name").fill("Lark");
  await phone.getByLabel("Password").fill(Accounts.guestPassword);
  await phone.getByRole("button", { name: "Sign In" }).tap();
  await expect(phone.getByRole("alert")).toContainText("not right");
  await phone.getByLabel("Password").fill("marble kitchen satellite");
  await phone.getByRole("button", { name: "Show What You Typed" }).tap();
  await expect(phone.getByLabel("Password")).toHaveAttribute("type", "text");
  await phone.getByRole("button", { name: "Sign In" }).tap();
  await Steps.synced(phone);
  await close();
  await context.close();
});

test("UX-107 a step that gives lasting access asks for the password in its place", async ({
  page,
}) => {
  await Accounts.signIn(page);
  // As after a quarter of an hour.
  let stale = true;
  await page.route("**/api/tokens", async (route) => {
    if (route.request().method() === "POST" && stale) {
      await route.fulfill({
        status: 403,
        json: {
          error: {
            code: "confirmPassword",
            message: "Enter your password to go on",
          },
        },
      });
      return;
    }
    await route.continue();
  });
  const integrations = await Steps.openSettings(page, "Integrations");
  const tokens = integrations.getByRole("region", { name: "API Tokens" });
  const ask = tokens.getByRole("form", { name: "Confirm Password" });
  await tokens.getByLabel("Name").fill("Kitchen display");
  await tokens.getByLabel("Name").press("Enter");
  await expect(ask.getByLabel("Password")).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await expect(tokens.getByRole("alert")).toHaveCount(0);
  await expect(tokens.getByLabel("Name")).toHaveValue("Kitchen display");

  await tokens.getByRole("button", { name: "Create Token" }).click();
  await ask.getByLabel("Password").fill("not the password");
  await page.keyboard.press("Enter");
  await expect(ask.getByRole("alert")).toContainText(
    "That is not your password",
  );
  stale = false;
  await ask.getByLabel("Password").fill(Accounts.owner.password);
  await page.keyboard.press("Enter");
  await expect(tokens.getByRole("textbox", { name: "New Token" })).toHaveValue(
    /^waymark_/,
  );
  await tokens.getByRole("button", { name: "Revoke Kitchen display" }).click();
  await Steps.confirm(page, "Revoke", "Kitchen display");
  await expect(tokens.getByText("Kitchen display")).toHaveCount(0);
});

test("UX-109 two-step sign-in is turned on in its place, and then asks for a code", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Finch");
  const security = await Steps.openSettings(guest, "Security");
  const twoStep = security.getByRole("region", { name: "Two-Step Sign-In" });
  await twoStep
    .getByRole("button", { name: "Turn On Two-Step Sign-In" })
    .press("Enter");
  await expect(twoStep.getByLabel("Code", { exact: true })).toBeFocused();
  await expect(guest.getByRole("dialog")).toHaveCount(0);
  await expect(twoStep.getByRole("img", { name: /QR code/ })).toBeVisible();
  await guest.keyboard.press("Escape");
  await expect(twoStep.getByRole("img", { name: /QR code/ })).toHaveCount(0);

  await twoStep
    .getByRole("button", { name: "Turn On Two-Step Sign-In" })
    .click();
  const key = await twoStep
    .getByLabel("Setup Key", { exact: true })
    .inputValue();
  await expect(
    twoStep.getByRole("link", { name: "open the app on this device" }),
  ).toHaveAttribute("href", new RegExp(`^otpauth://.*secret=${key}`));
  await twoStep.getByLabel("Code", { exact: true }).fill("12345");
  await guest.keyboard.press("Enter");
  await expect(twoStep.getByRole("alert")).toContainText("not right");
  await twoStep.getByLabel("Code", { exact: true }).fill(Accounts.codeFor(key));
  await guest.keyboard.press("Enter");
  const codes = twoStep.getByLabel("Recovery Codes");
  await expect(codes).toBeFocused();
  const [first = "", second = ""] = (await codes.inputValue()).split("\n");
  const saved = guest.waitForEvent("download");
  await twoStep.getByRole("button", { name: "Save as File" }).click();
  expect((await saved).suggestedFilename()).toBe("Waymark recovery codes.txt");
  await twoStep.getByRole("button", { name: "Done" }).click();
  await expect(twoStep).toContainText("10 recovery codes are left.");

  // A phone with the app: a wrong code, then the next one.
  const { phone, close } = await Doings.openPhone(browser, null);
  await phone.goto("/#/inbox");
  await phone.getByLabel("Name").fill("Finch");
  await phone.getByLabel("Password").fill(Accounts.guestPassword);
  await phone.getByRole("button", { name: "Sign In" }).tap();
  const code = phone.getByLabel("Code", { exact: true });
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute("inputmode", "numeric");
  await code.fill("12345");
  await phone.getByRole("button", { name: "Sign In" }).tap();
  await expect(phone.getByRole("alert")).toContainText("not right");
  await code.fill(Accounts.codeFor(key, 1));
  await phone.getByRole("button", { name: "Sign In" }).tap();
  await Steps.synced(phone);
  await close();

  // Without the app: a recovery code, with the keyboard.
  const other = await browser.newContext();
  const laptop = await other.newPage();
  const password = async (): Promise<void> => {
    await laptop.getByLabel("Name").fill("Finch");
    await laptop.getByLabel("Password").fill(Accounts.guestPassword);
    await laptop.keyboard.press("Enter");
  };
  await laptop.goto("/#/inbox");
  await password();
  await laptop.getByRole("button", { name: "Back" }).press("Enter");
  await password();
  await laptop
    .getByRole("button", { name: "Use a Recovery Code" })
    .press("Enter");
  await expect(laptop.getByLabel("Recovery Code")).toBeFocused();
  await laptop.keyboard.type(first.toLowerCase());
  await laptop.keyboard.press("Enter");
  await Steps.synced(laptop);
  await other.close();

  await guest.reload();
  await expect(twoStep).toContainText("9 recovery codes are left.");
  await twoStep
    .getByRole("button", { name: "Create New Recovery Codes" })
    .click();
  await expect(codes).toBeVisible();
  expect(await codes.inputValue()).not.toContain(second);
  await twoStep.getByRole("button", { name: "Done" }).click();
  await twoStep
    .getByRole("button", { name: "Turn Off Two-Step Sign-In" })
    .click();
  await Steps.confirm(guest, "Turn Off", "Two-Step Sign-In");
  await expect(
    twoStep.getByRole("button", { name: "Turn On Two-Step Sign-In" }),
  ).toBeVisible();
  await context.close();
});

test("UX-110 the owner lets someone in who lost their authenticator app", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Heron");
  const security = await Steps.openSettings(guest, "Security");
  const twoStep = security.getByRole("region", { name: "Two-Step Sign-In" });
  await twoStep
    .getByRole("button", { name: "Turn On Two-Step Sign-In" })
    .click();
  const key = await twoStep
    .getByLabel("Setup Key", { exact: true })
    .inputValue();
  await twoStep.getByLabel("Code", { exact: true }).fill(Accounts.codeFor(key));
  await twoStep.getByRole("button", { name: "Turn On" }).click();
  await expect(twoStep.getByLabel("Recovery Codes")).toBeVisible();

  await page.reload();
  const people = await Steps.openSettings(page, "People");
  const off = people.getByRole("button", {
    name: "Turn Off Two-Step Sign-In for Heron",
  });
  await off.click();
  await Steps.confirm(page, "Turn Off");
  await expect(off).toHaveCount(0);

  const { phone, close } = await Doings.openPhone(browser, {
    name: "Heron",
    password: Accounts.guestPassword,
  });
  await Steps.synced(phone);
  await close();
  await context.close();
});

test("UX-111 someone who forgot their password sets a new one with a link from their email", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Dunnock");
  // Their mailbox is one that turns email into tasks, so that the test can read it.
  await Steps.openSettings(guest, "Integrations");
  await guest.getByRole("button", { name: "Create Address" }).click();
  const address = await guest
    .getByText(/^tasks\+\S+@example\.com$/)
    .first()
    .innerText();

  const security = await Steps.openSettings(guest, "Security");
  const recovery = security.getByRole("region", { name: "Recovery Email" });
  await recovery
    .getByRole("button", { name: "Add Recovery Email" })
    .press("Enter");
  await expect(recovery.getByLabel("Email Address")).toBeFocused();
  await guest.keyboard.press("Escape");
  await expect(
    recovery.getByRole("button", { name: "Add Recovery Email" }),
  ).toBeFocused();
  await guest.keyboard.press("Enter");
  await guest.keyboard.type(address);
  await guest.keyboard.press("Enter");
  await expect(recovery.getByLabel("Code")).toBeFocused();
  await expect(guest.getByRole("dialog")).toHaveCount(0);
  // The mailbox is read in another tab, as people do.
  const mailbox = await context.newPage();
  const letter = await Doings.mailed(mailbox, /is your Waymark code/);
  const code = /\d{6}/.exec(await letter.innerText())?.[0] ?? "";
  await guest.keyboard.type(code);
  await guest.keyboard.press("Enter");
  await expect(recovery).toContainText(`goes to ${address}`);

  const { phone, close } = await Doings.openPhone(browser, null);
  await phone.goto("/#/inbox");
  await phone.getByRole("button", { name: "Forgot Your Password?" }).tap();
  await phone.getByLabel("Name").fill("Dunnock");
  await phone.getByRole("button", { name: "Send Link" }).tap();
  await expect(phone.getByRole("status")).toContainText("is on its way");
  await Doings.mailed(mailbox, /Set a new Waymark password/);
  // The whole message, of which the list shows a line.
  const kept = await mailbox.request.get("/api/sync/changes?since=0");
  const link =
    /https:[^\s"\\]+#\/reset\/[\w-]+/.exec(await kept.text())?.[0] ?? "";
  await phone.goto(link);
  await expect(phone.getByText("For the account Dunnock.")).toBeVisible();
  await phone.getByLabel("New Password").fill("nine copper kettles");
  await phone.getByRole("button", { name: "Set Password" }).tap();
  await expect(phone.getByRole("status")).toContainText("Sign in with it");
  await phone.getByLabel("Name").fill("Dunnock");
  await phone.getByLabel("Password").fill("nine copper kettles");
  await phone.getByRole("button", { name: "Sign In", exact: true }).tap();
  await Steps.synced(phone);

  // Everyone who was in is out, and the link is used up.
  await guest.reload();
  await expect(guest.getByRole("button", { name: "Sign In" })).toBeVisible();
  await guest.goto(link);
  await expect(guest.getByRole("alert")).toContainText("was used");
  await close();
  await context.close();
});

test("UX-112 the owner makes a link that lets someone set a new password", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Plover");
  await page.reload();
  const people = await Steps.openSettings(page, "People");
  await people
    .getByRole("button", { name: "Create Password Link for Plover" })
    .press("Enter");
  const link = await people
    .getByRole("textbox", { name: "Password Link for Plover" })
    .inputValue();

  // In a tab that shows Waymark already, with the keyboard alone.
  await guest.goto(link);
  await expect(guest.getByLabel("New Password")).toBeFocused();
  await guest.goBack();
  await Steps.synced(guest);
  await guest.goto(link);
  await expect(guest.getByLabel("New Password")).toBeFocused();
  await guest.keyboard.type("password1234");
  await guest.keyboard.press("Enter");
  await expect(guest.getByRole("alert")).toContainText("easy to guess");
  await guest.getByLabel("New Password").fill("nine copper kettles");
  await guest.keyboard.press("Enter");
  await expect(guest.getByRole("status")).toContainText("Sign in with it");
  await Accounts.signIn(guest, {
    name: "Plover",
    password: "nine copper kettles",
  });
  const activity = await Steps.openSettings(guest, "Security");
  await expect(activity).toContainText("Password set with a link");
  await expect(activity).toContainText("Password link made by the owner");
  await context.close();
});

test("UX-113 a new task's fields show what it will be, and set it without typing", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Field Notes");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Birds");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Birds" })).toBeVisible();
  await Steps.blur(page);
  await page.keyboard.press("q");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const line = dialog.getByRole("textbox", { name: "New Task" });
  await expect(
    dialog.getByRole("button", { name: "Project: Field Notes" }),
  ).toBeVisible();

  // What is picked before there is a title waits as well.
  await dialog.getByLabel("Priority").selectOption({ label: "Priority 3" });
  await line.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("q");
  await expect(
    dialog.getByLabel("Priority", { exact: true }).locator("option:checked"),
  ).toHaveText("Priority 3");
  await expect(line).toHaveValue("#Field Notes p3 ");

  // What is picked takes the place of what was typed, and the other way around.
  await line.press("End");
  await page.keyboard.type("Count the wrens @spring");
  await dialog.getByLabel("Priority").selectOption({ label: "Priority 1" });
  await expect(line).toHaveValue("#Field Notes p1 Count the wrens @spring");
  await Steps.choose(dialog, "Section", "Birds");
  await dialog.getByRole("button", { name: "Date", exact: true }).click();
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(
    dialog.getByRole("button", { name: "Date: Tomorrow" }),
  ).toBeVisible();
  await line.focus();
  await line.press("End");
  await page.keyboard.type(" today");
  await expect(
    dialog.getByRole("button", { name: "Date: Today" }),
  ).toBeVisible();
  await line.press("Enter");
  await expect(dialog).toHaveCount(0);
  const row = page
    .getByRole("region", { name: "Birds" })
    .locator("li.task", { hasText: "Count the wrens" });
  await expect(row).toHaveClass(/prio-1/);
  await expect(row).toContainText("Today");
  await expect(row).toContainText("@spring");
  await Steps.synced(page);

  // On a phone the same is done by touch, and every card is all on the screen.
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/today");
  await phone.getByRole("button", { name: "New Task" }).click();
  const panel = phone.getByRole("dialog", { name: "New Task" });
  await expect(
    panel.getByRole("button", { name: "Date: Today" }),
  ).toBeVisible();
  await panel
    .getByRole("textbox", { name: "New Task" })
    .pressSequentially("Fill feeders");
  for (const name of ["Date: Today", "Deadline", "Reminder", "Label"]) {
    await panel.getByRole("button", { name, exact: true }).tap();
    const card = phone.locator(".menu-card");
    await expect(card).toBeInViewport({ ratio: 1 });
    await phone.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
  }
  await panel.getByRole("button", { name: "Label", exact: true }).tap();
  await phone.locator(".menu-card").getByRole("textbox").fill("spring");
  await phone.getByRole("button", { name: "@spring", exact: true }).tap();
  await phone.keyboard.press("Escape");
  await panel.getByRole("button", { name: "Add Task" }).tap();
  await expect(
    phone.locator("li.task", { hasText: "Fill feeders" }),
  ).toContainText("@spring");
  await close();
});

test("UX-114 sub-tasks are added along with their task", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Punt Shed");
  const line = page.getByRole("textbox", { name: "Add Task" });
  const sub = (number: number): Locator =>
    page.getByRole("textbox", { name: `Sub-Task ${String(number)}` });
  await line.fill("Launch the boat");
  await line.press("Tab");
  await page.keyboard.press("Tab");
  await expect(sub(1)).toBeFocused();
  await page.keyboard.type("Check the hull p1");
  await page.keyboard.press("Enter");
  await expect(sub(2)).toBeFocused();
  await page.keyboard.type("Not this");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await sub(2).fill("");
  await page.keyboard.press("Backspace");
  await expect(sub(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sub(2)).toBeFocused();
  // What is pasted takes the place of what is selected, one line each.
  await page.keyboard.type("Not this");
  await sub(2).evaluate((input: HTMLInputElement) => {
    input.select();
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", "- Find the oars\n- [A] Wax them");
    input.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(sub(2)).toHaveValue("Find the oars");
  await expect(sub(3)).toHaveValue("[A] Wax them");
  await expect(sub(3)).toBeFocused();
  await page.getByRole("button", { name: "Remove Sub-Task 3" }).click();

  // It all waits while another page is looked at.
  await page.goto("/#/today");
  await page.goBack();
  await expect(sub(2)).toHaveValue("Find the oars");
  await sub(2).press("Enter");
  await expect(sub(3)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(line).toBeFocused();
  await expect(line).toHaveValue("");
  const rows = page.locator("main li.task");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText("Check the hull");
  await expect(rows.nth(1)).toHaveClass(/prio-1/);
  await expect(rows.nth(2)).toContainText("Find the oars");
  await Steps.blur(page);
  await page.keyboard.press("Control+z");
  await expect(rows).toHaveCount(0);
  await Steps.synced(page);

  const { phone, close } = await Doings.openPhone(browser);
  await phone.getByRole("button", { name: "New Task" }).click();
  const panel = phone.getByRole("dialog", { name: "New Task" });
  const field = (name: string): Locator => panel.getByRole("textbox", { name });
  await field("New Task").fill("Paint the boat");
  await panel.getByRole("button", { name: "Add Sub-Task", exact: true }).tap();
  await expect(field("Sub-Task 1")).toBeFocused();
  await field("Sub-Task 1").fill("Sand it");
  await field("Sub-Task 2").fill("Prime it");
  await panel.getByRole("button", { name: "Remove Sub-Task 1" }).tap();
  await expect(field("Sub-Task 1")).toHaveValue("Prime it");
  await panel.getByRole("button", { name: "Add Task" }).tap();
  await expect(panel).toHaveCount(0);
  await phone.goto("/#/inbox");
  await expect(phone.locator("li.task", { hasText: "Prime it" })).toBeVisible();
  await close();
});

test("UX-115 a description shows its Markdown, and pressing it edits the text", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Reading Room");
  await Steps.capture(page, "Shelve the atlases");
  await Steps.open(page.locator("li.task"));
  const panel = page.getByRole("complementary", { name: "Task Details" });
  const notes = panel.getByRole("textbox", { name: "Description" });
  await notes.fill(
    "## By **size**\n- [the plan](https://example.com/plan)\n- <img src=x onerror=alert(1)>",
  );
  await notes.press("Control+Enter");
  const shown = panel.locator(".description-view");
  await expect(shown.getByRole("heading", { name: "By size" })).toBeVisible();
  await expect(shown.getByRole("listitem")).toHaveCount(2);
  await expect(shown.locator("img")).toHaveCount(0);
  await expect(shown.getByRole("link", { name: "the plan" })).toHaveAttribute(
    "href",
    "https://example.com/plan",
  );
  await expect(page.locator("li.task .task-description")).toHaveText("By size");

  await shown.getByRole("heading").click();
  await expect(notes).toBeFocused();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" too");
  await page.keyboard.press("Control+Enter");
  await expect(shown).toContainText("too");
  // The keyboard gets there as well.
  await shown.getByRole("button", { name: "Edit" }).press("Enter");
  await expect(notes).toBeFocused();
  await notes.fill("Plain words");
  await notes.press("Control+Enter");
  await expect(notes).toHaveValue("Plain words");
  await expect(shown).toHaveCount(0);

  // Saving what turns into Markdown is one change, which one Undo takes back.
  await notes.fill("**Loud** words");
  await notes.press("Control+Enter");
  await expect(shown).toHaveText(/^Loud words/);
  await Steps.blur(page);
  await page.keyboard.press("Control+z");
  await expect(notes).toHaveValue("Plain words");
});

test("UX-116 search groups what it finds, and starts from what was open lately", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Quartz Cellar");
  await Steps.capture(page, "Sweep the quartz @quartz-dust");
  await Steps.open(page.locator("li.task"));
  await page.goto("/#/settings/general");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await Steps.blur(page);
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog", { name: "Search" });
  const field = search.getByRole("textbox");
  const group = (name: string): Locator =>
    search.getByRole("region", { name, exact: true });
  await expect(
    group("Recent").getByRole("button", { name: "Quartz Cellar" }),
  ).toBeVisible();
  await expect(group("Go To")).toContainText("GthenT");
  await expect(group("Projects")).toHaveCount(0);

  await field.fill("quartz");
  await expect(group("Tasks")).toContainText("Sweep the quartz");
  await expect(group("Labels")).toContainText("quartz-dust");
  await expect(search.getByRole("region").first()).toHaveAccessibleName(
    "Projects",
  );
  await search.getByRole("button", { name: "Labels", exact: true }).click();
  await expect(field).toHaveValue("@quartz");
  await expect(field).toBeFocused();
  await expect(group("Projects")).toHaveCount(0);
  await field.fill(">");
  await expect(group("Commands").getByRole("button")).toHaveCount(10);

  // A long list opens in place, and the choice stays where it was.
  await field.fill("settings");
  const settings = group("Settings").getByRole("listitem");
  await expect(settings).toHaveCount(6);
  // Tasks of other tests may stand above, so go down to the row itself.
  const chosen = search.locator("[aria-current=true]");
  const rows = await search.getByRole("listitem").count();
  for (let step = 0; step < rows; step += 1) {
    if ((await chosen.textContent()) === "Show all 7") {
      break;
    }
    await page.keyboard.press("ArrowDown");
  }
  await expect(chosen).toHaveText("Show all 7");
  await page.keyboard.press("Enter");
  await expect(settings).toHaveCount(7);
  await page.keyboard.press("Enter");
  await expect(search).toHaveCount(0);
  await expect(page).toHaveURL(/settings\/data$/);
});

test("UX-117 what is picked for a new task is written in its title", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Apple Loft");
  await Steps.newProject(page, "Cider Press Oil");
  await Steps.newProject(page, "Cider Press");
  await page.keyboard.press("q");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const line = dialog.getByRole("textbox", { name: "New Task" });
  // Where the page puts it is written there, and the title goes after it.
  await expect(line).toHaveValue("#Cider Press ");
  await page.keyboard.type("Oil the screw");
  await expect(line).toHaveValue("#Cider Press Oil the screw");
  // The words after a name are not a longer name, also where there is one.
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Project: Cider Press", exact: true }),
  ).toBeVisible();
  // Another choice takes the place of the words, and typed words set the field.
  await Steps.choose(dialog, "Project", "Apple Loft");
  await expect(line).toHaveValue("#Apple Loft Oil the screw");
  await dialog.getByRole("button", { name: "Date", exact: true }).click();
  await dialog.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(line).toHaveValue("#Apple Loft Oil the screw tomorrow ");
  await line.press("End");
  await page.keyboard.type("today ");
  await expect(line).toHaveValue("#Apple Loft Oil the screw today ");
  await expect(
    dialog.getByRole("button", { name: "Date: Today" }),
  ).toBeVisible();
  // Taking the words out empties the field.
  await dialog.getByRole("button", { name: "Keep “today” as Text" }).click();
  await expect(
    dialog.getByRole("button", { name: "Date", exact: true }),
  ).toBeVisible();
  await line.fill("Oil the screw #Apple Loft p2");
  await line.press("Enter");
  await page.getByRole("link", { name: "Apple Loft" }).click();
  await expect(page.locator("main li.task")).toHaveClass(/prio-2/);
  await expect(page.locator(".view .task-title")).toHaveText("Oil the screw");
});

test("UX-118 the fields of a new task stay on one row, with examples set apart", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Tide Tables");
  await page.keyboard.press("q");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const fields = dialog.getByRole("group", { name: "New Task Details" });
  const rows = async (): Promise<number> =>
    fields
      .locator(".pick")
      .evaluateAll(
        (all) =>
          new Set(all.map((one) => Math.round(one.getBoundingClientRect().top)))
            .size,
      );
  const example = fields.locator(".example").first();
  await expect(example).toBeVisible();
  await expect(example).toHaveCSS("font-style", "italic");
  expect(await rows()).toBe(1);
  // Everything is in the dialog, the way to Help too.
  const help = fields.getByRole("link", { name: "Typing Shortcuts" });
  expect((await Steps.across(help)).end).toBeLessThan(
    (await Steps.across(dialog)).end - 8,
  );
  // Values take the room of the examples, and then of the names.
  await page.keyboard.type(
    "Chart the bar every weekday 9:30am for 1h 30m {next friday} p2 ",
  );
  await expect(
    fields.getByRole("button", { name: /^Deadline: / }),
  ).toBeVisible();
  expect(await rows()).toBe(1);
  await page.setViewportSize({ width: 800, height: 700 });
  await expect(example).toBeHidden();
  expect(await rows()).toBe(1);

  // All the days to choose from at once are on one row too.
  await fields.getByRole("button", { name: /^Deadline: / }).click();
  const near = fields.locator(".near-days button");
  await expect(near).toHaveCount(4);
  const tops = await near.evaluateAll((all) =>
    all.map((one) => one.getBoundingClientRect().top),
  );
  expect(new Set(tops).size).toBe(1);
  // The button that adds and opens is beside the one that only adds.
  const open = await Steps.across(
    dialog.getByRole("button", { name: "Add and Open" }),
  );
  const add = await Steps.across(
    dialog.getByRole("button", { name: "Add Task" }),
  );
  expect(Math.abs(add.start - open.end)).toBeLessThan(8);
});

test("UX-119 sub-tasks change places before their task is added", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Knot Board");
  await page.keyboard.press("q");
  const values = async (root: Locator): Promise<string[]> =>
    root
      .getByRole("textbox", { name: /^Sub-Task/ })
      .evaluateAll((all: HTMLInputElement[]) => all.map(({ value }) => value));
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const sub = (number: number): Locator =>
    dialog.getByRole("textbox", { name: `Sub-Task ${String(number)}` });
  await page.keyboard.type("Tie knots");
  await dialog
    .getByRole("button", { name: "Add Sub-Task", exact: true })
    .click();
  await sub(1).fill("Reef");
  await sub(2).fill("Bowline");
  await sub(3).fill("Hitch");
  await sub(3).press("Alt+ArrowUp");
  await expect
    .poll(async () => values(dialog))
    .toEqual(["Reef", "Hitch", "Bowline", ""]);
  await expect(sub(2)).toBeFocused();
  const grip = dialog.getByRole("button", {
    name: "Move Sub-Task 1",
    exact: true,
  });
  const from = await grip.boundingBox();
  const to = await sub(3).boundingBox();
  await page.mouse.move((from?.x ?? 0) + 5, (from?.y ?? 0) + 10);
  await page.mouse.down();
  await page.mouse.move((from?.x ?? 0) + 5, (to?.y ?? 0) + 12, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => values(dialog))
    .toEqual(["Hitch", "Bowline", "Reef", ""]);
  await dialog.getByRole("button", { name: "Add Task" }).click();
  await expect(page.locator(".view .task-title")).toHaveText([
    "Tie knots",
    "Hitch",
    "Bowline",
    "Reef",
  ]);
  await Steps.synced(page);

  const { phone, close } = await Doings.openPhone(browser);
  await phone.getByRole("button", { name: "New Task" }).click();
  const panel = phone.getByRole("dialog", { name: "New Task" });
  await panel.getByRole("button", { name: "Add Sub-Task", exact: true }).tap();
  await panel.getByRole("textbox", { name: "Sub-Task 1" }).fill("Over");
  await panel.getByRole("textbox", { name: "Sub-Task 2" }).fill("Under");
  await Finger.carry(
    phone,
    panel.getByRole("button", { name: "Move Sub-Task 2", exact: true }),
    panel.getByRole("textbox", { name: "Sub-Task 1" }),
    0.5,
  );
  await expect.poll(async () => values(panel)).toEqual(["Under", "Over", ""]);
  await panel.getByRole("button", { name: "Close" }).tap();
  await close();
});

test("UX-120 a section folds under its heading and stays folded", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Seed Drawers");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Beans");
  await page.keyboard.press("Enter");
  await Steps.capture(page, "Label the peas /Beans");
  await Steps.capture(page, "Buy envelopes");
  const beans = page.getByRole("region", { name: "Beans" });
  await expect(beans.locator("li.task")).toHaveCount(1);
  const fold = beans.getByRole("button", { name: "Show Tasks in Beans" });
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await fold.click();
  await expect(beans.locator("li.task")).toHaveCount(0);
  await expect(beans.locator(".count")).toHaveText("1");
  await expect(page.locator(".view li.task")).toHaveCount(1);
  await Steps.synced(page);

  // A finger opens it again on a phone, where it is folded too.
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto(page.url());
  const there = phone.getByRole("region", { name: "Beans" });
  await expect(there).toBeVisible();
  await expect(there.locator("li.task")).toHaveCount(0);
  await there.getByRole("button", { name: "Show Tasks in Beans" }).tap();
  await expect(there.locator("li.task")).toHaveCount(1);
  await close();
});

test("UX-121 the account name opens what belongs to the account", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Bittern");
  const name = guest.getByRole("button", { name: "Bittern" });
  await name.click();
  const menu = guest.getByRole("group", { name: "Account" });
  await expect(menu.getByRole("link")).toHaveText(["Settings"]);
  await expect(
    guest.getByRole("link", { name: "Settings", exact: true }),
  ).toHaveCount(1);
  await menu.getByRole("link", { name: "Settings" }).click();
  await expect(guest).toHaveURL(/settings\/general$/);
  await expect(menu).toHaveCount(0);
  await name.press("Enter");
  await menu.getByRole("button", { name: "Keyboard shortcuts" }).click();
  await expect(
    guest.getByRole("dialog", { name: "Keyboard Shortcuts" }),
  ).toBeVisible();
  await guest.keyboard.press("Escape");
  await name.click();
  await menu.getByRole("button", { name: "Sign out" }).click();
  await expect(guest.getByRole("button", { name: "Sign In" })).toBeVisible();
  await context.close();
});

test("UX-122 a description is written with lists that go on, buttons, and a preview", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Bake House");
  await Steps.capture(page, "Bake the loaves");
  await Steps.open(page.locator("li.task"));
  const panel = page.getByRole("complementary", { name: "Task Details" });
  const notes = panel.getByRole("textbox", { name: "Description" });
  await notes.focus();
  await page.keyboard.type("- [ ] Rye");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Wheat");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Fine");
  await expect(notes).toHaveValue("- [ ] Rye\n- [ ] Wheat\n  - [ ] Fine");
  // An empty item goes a level out, and then ends the list.
  for (const [key, text] of [
    ["Enter", "- [ ] Rye\n- [ ] Wheat\n  - [ ] Fine\n  - [ ] "],
    ["Enter", "- [ ] Rye\n- [ ] Wheat\n  - [ ] Fine\n- [ ] "],
    ["Enter", "- [ ] Rye\n- [ ] Wheat\n  - [ ] Fine\n"],
  ] as const) {
    await page.keyboard.press(key);
    await expect(notes).toHaveValue(text);
  }
  await page.keyboard.press("Enter");
  await page.keyboard.type("Hot");
  await page.keyboard.press("Shift+Control+ArrowLeft");
  const tools = panel.getByRole("toolbar", { name: "Format" });
  await tools.getByRole("button", { name: "Bold" }).click();
  await expect(notes).toHaveValue(/\n\*\*Hot\*\*$/);
  await expect(notes).toBeFocused();
  await page.keyboard.press("Control+Shift+P");
  const preview = panel.getByRole("group", { name: "Preview" });
  await expect(preview.locator("strong")).toHaveText("Hot");
  await expect(preview.getByRole("checkbox")).toHaveCount(3);
  await tools.getByRole("button", { name: "Write" }).click();
  await expect(preview).toHaveCount(0);
  await page.keyboard.press("Control+Enter");

  // Where it is read, a box is ticked without editing.
  const shown = panel.locator(".description-view");
  await shown.getByRole("checkbox").first().click();
  await expect(shown.getByRole("checkbox").first()).toBeChecked();
  await expect(notes).toHaveCount(0);
  await Steps.synced(page);

  const { phone, close } = await Doings.openPhone(browser);
  await phone.getByRole("button", { name: "New Task" }).click();
  const dialog = phone.getByRole("dialog", { name: "New Task" });
  const more = dialog.getByRole("textbox", { name: "New Description" });
  await more.fill("Salt");
  await more.focus();
  await dialog.getByRole("button", { name: "List", exact: true }).tap();
  await expect(more).toHaveValue("- Salt");
  await more.fill("");
  await dialog.getByRole("button", { name: "Close" }).tap();
  await close();
});

test("UX-123 the arrows go through an open task, and Escape steps back out", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Rope Locker");
  await Steps.capture(page, "Coil the lines");
  await Steps.capture(page, "Whip the ends");
  const rows = page.locator(".view li.task");
  const panel = page.getByRole("complementary", { name: "Task Details" });
  await Steps.blur(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("o");
  await expect(panel).toBeVisible();
  await page.keyboard.press("o");
  const stop = (name: string): Locator =>
    panel.locator(`[data-stop][aria-label="${name}"]`);
  await expect(stop("Title")).toBeFocused();
  const field = (name: RegExp): Locator => panel.getByRole("button", { name });
  // Up and Down only go from field to field; nothing is edited, and the list stays.
  for (const next of [
    stop("Description"),
    field(/^Project:/),
    field(/^Priority:/),
    field(/^Date:/),
  ]) {
    await page.keyboard.press("ArrowDown");
    await expect(next).toBeFocused();
  }
  await expect(rows.first()).toHaveClass(/selected/);
  // Enter opens the one the keys are at, and Escape shuts it and stays there.
  await page.keyboard.press("Enter");
  await expect(panel.locator(".menu-card")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel.locator(".menu-card")).toHaveCount(0);
  await expect(field(/^Date:/)).toBeFocused();
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press("ArrowUp");
  }
  await expect(stop("Title")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("textbox", { name: "Title" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(stop("Title")).toBeFocused();
  // Then to the list, which closes the task; there the arrows go through tasks.
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(rows.first()).toHaveClass(/selected/);
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toHaveClass(/selected/);
});

test("UX-124 Tab passes over the checkboxes of a list", async ({ page }) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Lamp Room");
  await Steps.capture(page, "Trim the wick");
  await Steps.capture(page, "Fill the lamp");
  await page.locator(".view li.task .task-body").first().focus();
  const seen: string[] = [];
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press("Tab");
    seen.push(
      await page.evaluate(
        () => document.activeElement?.getAttribute("role") ?? "",
      ),
    );
  }
  expect(seen).not.toContain("checkbox");
  await expect(
    page.locator(".view li.task").getByRole("checkbox").first(),
  ).toHaveAttribute("tabindex", "-1");
});

test("UX-125 a long list of choices shows a few and finds the rest", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Paint Shelf");
  const names = Array.from({ length: 11 }, (_, at) => `hue${String(at + 10)}`);
  await Steps.capture(
    page,
    `Sort the tins ${names.map((n) => `@${n}`).join(" ")}`,
  );
  await Steps.capture(page, "Shake the tins");
  await Steps.open(page.locator("li.task").last());
  const panel = page.getByRole("complementary", { name: "Task Details" });
  await panel.getByRole("button", { name: "Add Label" }).click();
  const card = panel.locator(".menu-card");
  await expect(card.locator(".menu-item")).toHaveCount(8);
  await expect(card).toContainText(/\d+ more\. Type to find them\./);
  // What is chosen keeps its place.
  const shown = await card.locator(".menu-item").allTextContents();
  await card.locator(".menu-item").nth(4).click();
  await expect(card.locator(".menu-item")).toHaveText(shown);
  await expect(card.locator(".menu-item").nth(4)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await card.getByRole("textbox").focus();
  await page.keyboard.type("hue20");
  await expect(card.locator(".menu-item")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.locator("li.task").last()).toContainText("@hue20");
});

test("UX-126 the arrows stop at sections, and keys change the one they are at", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Sail Store");
  for (const name of ["Jibs", "Mainsails"]) {
    await Steps.pressMore(page, "Add section");
    await page.getByRole("textbox", { name: "Add section" }).fill(name);
    await page.keyboard.press("Enter");
  }
  await Steps.capture(page, "Sweep the floor");
  await Steps.capture(page, "Patch the jib /Jibs");
  const rows = page.locator(".view li.task");
  await expect(rows).toHaveCount(2);
  const heading = (name: string): Locator =>
    page.locator(".view").getByRole("heading", { name });
  const own = page.locator('[data-add-stop=""]');
  const names = page.locator(".view .heading-name");
  await Steps.blur(page);
  await page.keyboard.press("ArrowDown");
  await expect(heading("No Section")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(rows.first()).toHaveClass(/selected/);
  await page.keyboard.press("ArrowDown");
  await expect(own).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(heading("Jibs")).toBeFocused();
  await expect(page.locator(".view .task.selected")).toHaveCount(0);

  // Left folds it, and the arrows pass over what is folded away.
  await page.keyboard.press("ArrowLeft");
  await expect(rows).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(heading("Mainsails")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  await expect(rows).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await expect(rows.last()).toHaveClass(/selected/);
  await expect(heading("Jibs")).not.toBeFocused();
  await page.keyboard.press("ArrowUp");

  await page.keyboard.press("Control+ArrowDown");
  await expect(names).toHaveText(["Mainsails", "Jibs"]);
  await expect(heading("Jibs")).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Section Name" }).fill("Headsails");
  await page.keyboard.press("Enter");
  await expect(heading("Headsails")).toBeFocused();
  // A key for a task does nothing to the section, nor to a task beside it.
  await page.keyboard.press("e");
  await expect(rows).toHaveCount(2);
  // Once a selected task is done, the next key is for the task after it, not for the section.
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press("ArrowUp");
  }
  await expect(rows.first()).toHaveClass(/selected/);
  await page.keyboard.press("x");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(heading("Mainsails")).toBeFocused();
  await page.keyboard.press("e");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveClass(/selected/);
  await expect(heading("Mainsails")).not.toBeFocused();
  await page.keyboard.press("Delete");
  await expect(rows).toHaveCount(0);
  await expect(names).toHaveText(["Mainsails", "Headsails"]);
  await page.keyboard.press("Control+z");
  await expect(rows).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(rows).toHaveCount(2);
  await Steps.blur(page);
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press("ArrowUp");
  }
  await expect(heading("Mainsails")).toBeFocused();
  // It asks first, however long the key is held, and Escape keeps the section.
  await page.keyboard.down("Delete");
  await page.keyboard.down("Delete");
  await page.keyboard.up("Delete");
  await expect(names).toHaveText(["Mainsails", "Headsails"]);
  await page.keyboard.press("Escape");
  await expect(heading("Mainsails")).toBeFocused();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Enter");
  await expect(names).toHaveText(["Headsails"]);
  await page.keyboard.press("Control+z");
  await expect(names).toHaveText(["Mainsails", "Headsails"]);
  await Steps.blur(page);
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press("ArrowUp");
  }
  await expect(heading("Headsails")).toBeFocused();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Enter");
  await expect(names).toHaveText(["Mainsails"]);
  await expect(rows).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(names).toHaveText(["Mainsails", "Headsails"]);
  await expect(rows).toHaveCount(2);

  // The same in a table, where the name is not a button.
  await page.keyboard.press("v");
  await page
    .getByRole("group", { name: "Display" })
    .getByLabel("Layout")
    .selectOption("Table");
  await page.keyboard.press("Escape");
  await expect(page.locator(".task-table")).toBeVisible();
  await Steps.blur(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const group = page.locator(".table-group", { hasText: "Headsails" });
  await expect(group).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Rename" }).fill("Foresails");
  await page.keyboard.press("Enter");
  await expect(
    page.locator(".table-group", { hasText: "Foresails" }),
  ).toBeFocused();
});

test("UX-127 one key opens the menu of whatever the keys are at", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Chart Table");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Tides");
  await page.keyboard.press("Enter");
  await Steps.capture(page, "Fold the charts");
  const rows = page.locator(".view li.task");
  await expect(rows).toHaveCount(1);
  const shut = async (title: "Task" | "Section" | "Place"): Promise<void> => {
    await expect(Doings.menuOf(page, title)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(Doings.menuOf(page, title)).toHaveCount(0);
  };
  await Steps.blur(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press(".");
  await shut("Task");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press(".");
  await shut("Section");
  await expect(
    page.locator(".view").getByRole("heading", { name: "Tides" }),
  ).toBeFocused();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Chart Table" })
    .first()
    .focus();
  await page.keyboard.press(".");
  await shut("Place");
  // On Manage, also from a button in the row.
  await page.goto("/#/manage/projects");
  await page
    .locator(".manage-row", { hasText: "Chart Table" })
    .getByRole("button")
    .first()
    .focus();
  await page.keyboard.press(".");
  await shut("Place");
  await page.goBack();
  // In the open task it is the task's own menu, where its details are.
  await Steps.open(rows.first());
  const panel = page.getByRole("complementary", { name: "Task Details" });
  await page.keyboard.press("o");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press(".");
  await expect(panel.locator('[data-menu="task"] .menu-card')).toBeVisible();
});

/** Steps that several promises need. */
class Doings {
  /** A push subscription the page believes in; a test browser has no push service to ask. It runs in the page. */
  static readonly fakePushManager = (): void => {
    let current: object | null = null;
    const endpoint = "https://push.example.com/e2e";
    const subscription = {
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: "key", auth: "secret" } }),
      unsubscribe: async () => {
        current = null;
        return Promise.resolve(true);
      },
    };
    Object.assign(PushManager.prototype, {
      subscribe: async () => {
        current = subscription;
        return Promise.resolve(subscription);
      },
      getSubscription: async () => Promise.resolve(current),
    });
  };

  /** Change the task whose details are open as one line. */
  static async editAsText(page: Page): Promise<void> {
    await page.getByRole("button", { name: "More for This Task" }).click();
    await page.getByRole("button", { name: "Edit as text" }).click();
  }

  /** Send a message through the test mail server, which listens next to Waymark. */
  static async sendEmail(
    to: string,
    subject: string,
    text: string,
  ): Promise<void> {
    const socket = connect(Steps.port(1), "127.0.0.1");
    socket.setEncoding("utf8");
    await new Promise<void>((resolve, reject) => {
      socket.on("error", reject);
      socket.on("data", (answer: string) => {
        if (answer.includes("250 kept")) {
          resolve();
        }
      });
      socket.write(
        [
          "HELO test",
          "MAIL FROM:<someone@example.com>",
          `RCPT TO:<${to}>`,
          "DATA",
          `To: ${to}`,
          `Subject: ${subject}`,
          "",
          text,
          ".",
          "",
        ].join("\r\n"),
      );
    });
    socket.destroy();
  }

  /** Drag onto a group as a person does: let go once the page shows where it will land. */
  static async dragOver(
    page: Page,
    what: Locator,
    group: Locator,
  ): Promise<void> {
    await what.hover();
    await page.mouse.down();
    await group.hover();
    await expect(async () => {
      await group.hover();
      await expect(page.locator(".drop-end, .drop-before")).not.toHaveCount(0, {
        timeout: 200,
      });
    }).toPass();
    await page.mouse.up();
  }

  /** A phone: a narrow screen worked with a finger. */
  static async openPhone(
    browser: Browser,
    account: {
      readonly name: string;
      readonly password: string;
    } | null = Accounts.owner,
  ): Promise<{ readonly phone: Page; readonly close: () => Promise<void> }> {
    const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 375, height: 740 },
      userAgent:
        "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
    });
    const phone = await context.newPage();
    if (account !== null) {
      await Accounts.signIn(phone, account);
    }
    return {
      phone,
      close: async () => {
        await Steps.synced(phone);
        await context.close();
      },
    };
  }

  /** Write a filter on the Manage page. */
  static async newFilter(
    page: Page,
    name: string,
    query: string,
  ): Promise<void> {
    await page.goto("/#/manage/filters");
    const filters = page
      .getByRole("main", { name: "Manage" })
      .getByRole("region", { name: "Filters" });
    await filters.getByRole("button", { name: "New Filter" }).click();
    await filters.getByLabel("Filter Name").fill(name);
    await filters.getByLabel("Query").fill(query);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  }

  /** An open menu of something right-clicked or held. */
  static menuOf(page: Page, name: "Task" | "Section" | "Place"): Locator {
    return page.getByRole("group", { name, exact: true });
  }

  /** A list of the Manage page, and the names in it. */
  static managed(
    page: Page,
    title: string,
  ): { list: Locator; names: Locator; row: (name: string) => Locator } {
    const list = page
      .getByRole("main", { name: "Manage" })
      .getByRole("region", { name: title });
    return {
      list,
      names: list.locator(".manage-row > a"),
      row: (name) => list.locator(".manage-row", { hasText: name }),
    };
  }

  /** Look for new email, and give the task that a message became. */
  static async mailed(page: Page, title: RegExp): Promise<Locator> {
    await Steps.openSettings(page, "Integrations");
    await page.getByRole("button", { name: "Check for Email Now" }).click();
    await page.goto("/#/inbox");
    await Steps.synced(page);
    const row = page.locator("li.task", { hasText: title });
    await expect(row).toHaveCount(1);
    return row;
  }

  /** Write a project's list as text, from its own page. */
  static async fillList(page: Page, text: string): Promise<void> {
    await Steps.pressMore(page, "Edit as text");
    await page.getByRole("textbox", { name: "List as Text" }).fill(text);
    await page.keyboard.press("Control+Enter");
    await expect(
      page.getByRole("textbox", { name: "List as Text" }),
    ).toHaveCount(0);
  }
}

test("UX-128 Left and Right fold sections and sub-tasks, and so do buttons", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Kite Loft");
  await Doings.fillList(
    page,
    "Sweep the loft\n## Frames\nBend the spars\n  Soak them\n    Boil water\n  Clamp them\nGlue the joints",
  );
  const rows = page.locator(".view li.task");
  await expect(rows).toHaveCount(6);
  const frames = page.locator(".view").getByRole("heading", { name: "Frames" });
  await Steps.blur(page);
  for (let at = 0; at < 4; at += 1) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(frames).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(rows).toHaveCount(1);
  // Again changes nothing: a heading is under nothing.
  await page.keyboard.press("ArrowLeft");
  await expect(rows).toHaveCount(1);
  await expect(frames).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(rows).toHaveCount(6);

  await page.keyboard.press("ArrowDown");
  const parent = rows.filter({ hasText: "Bend the spars" });
  await expect(parent).toHaveClass(/selected/);
  // What is shown already is gone into, and Left comes back out, a level at a time.
  const soak = rows.filter({ hasText: "Soak them" });
  await page.keyboard.press("ArrowRight");
  await expect(soak).toHaveClass(/selected/);
  await page.keyboard.press("ArrowRight");
  await expect(rows.filter({ hasText: "Boil water" })).toHaveClass(/selected/);
  await page.keyboard.press("ArrowLeft");
  await expect(soak).toHaveClass(/selected/);
  await page.keyboard.press("ArrowLeft");
  await expect(rows).toHaveCount(5);
  await page.keyboard.press("ArrowRight");
  await expect(rows).toHaveCount(6);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(parent).toHaveClass(/selected/);
  await page.keyboard.press("ArrowLeft");
  await expect(rows).toHaveCount(3);
  await expect(parent).toHaveClass(/selected/);
  await expect(parent).toContainText("0/2");
  await page.keyboard.press("ArrowDown");
  await expect(rows.filter({ hasText: "Glue the joints" })).toHaveClass(
    /selected/,
  );
  // It stays that way.
  await Steps.synced(page);
  await page.reload();
  await expect(rows).toHaveCount(3);
  const fold = page.getByRole("button", {
    name: "Show Sub-Tasks of Bend the spars",
  });
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await fold.click();
  // What was folded within it still is.
  await expect(rows).toHaveCount(5);
  await expect(page.locator(".panel")).toHaveCount(0);

  // After Right a key is for the task, and not for the heading it is under.
  await page.keyboard.press("ArrowUp");
  await expect(frames).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(parent).toHaveClass(/selected/);
  await page.keyboard.press("Delete");
  await expect(frames).toBeVisible();
  await expect(rows).toHaveCount(2);
});

test("UX-129 Everything shows projects with their sections, which fold and change in place", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Boat Shed");
  await Doings.fillList(page, "Order varnish\n## Hull\nSand the keel");
  await page.getByRole("link", { name: "Everything", exact: true }).click();
  const region = (name: string): Locator =>
    page.locator(".view").getByRole("region", { name, exact: true });
  const project = region("Boat Shed").getByRole("heading");
  const hull = region("Hull").getByRole("heading");
  await expect(hull).toBeVisible();
  // The heading has the count of all that is under it.
  await expect(project).toContainText("2");

  // The keys go from the task before it to the section, and to the project.
  await Steps.light(
    region("Boat Shed").locator("li.task", { hasText: "Order varnish" }),
  );
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(hull).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".view").getByText("Sand the keel")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Section Name" }).fill("Keel");
  await page.keyboard.press("Enter");
  const keel = region("Keel").getByRole("heading");
  await expect(keel).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(project).toBeFocused();
  await page.keyboard.press(".");
  await expect(Doings.menuOf(page, "Place")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(project).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(keel).toHaveCount(0);
  await expect(page.locator(".view").getByText("Order varnish")).toHaveCount(0);
  await expect(project).toContainText("2");
  await page.getByRole("button", { name: "Show Tasks in Boat Shed" }).click();

  // A task added there goes to that project and section.
  await page.getByRole("button", { name: "Add Task to Keel" }).click();
  await page.keyboard.type("Fill the gaps");
  await page.keyboard.press("Enter");
  await expect(region("Keel").locator("li.task")).toHaveCount(2);
  await project.getByRole("link", { name: "Boat Shed" }).click();
  await expect(
    page.getByRole("heading", { name: "Boat Shed", level: 1 }),
  ).toBeVisible();
  await expect(region("Keel").locator("li.task")).toHaveCount(2);

  // In a table, a folded project keeps its row, also when it was the last thing there.
  await page.goto("/#/everything");
  await expect(project).toBeVisible();
  await page.keyboard.press("v");
  await page
    .getByRole("group", { name: "Display" })
    .getByLabel("Layout")
    .selectOption("Table");
  await page.keyboard.press("Escape");
  const unfolded = page.locator(
    ".task-table .section-fold[aria-expanded=true]",
  );
  await expect(unfolded.first()).toBeVisible();
  while ((await unfolded.count()) > 0) {
    await unfolded.first().click();
  }
  const row = page.locator(".table-group", { hasText: "Boat Shed" });
  await row.getByRole("button", { name: "Show Tasks in Boat Shed" }).click();
  await expect(
    page.locator(".table-task", { hasText: "Order varnish" }),
  ).toBeVisible();
  // A table draws no lines in its groups, so it has one of its own.
  await expect(
    page.getByRole("textbox", { name: "Add Task", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("v");
  await page
    .getByRole("group", { name: "Display" })
    .getByLabel("Layout")
    .selectOption("List");
  await page.keyboard.press("Escape");
});

test("UX-130 Page Down and Page Up go through search results by the page", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Search" });
  await dialog.getByRole("textbox").fill("e");
  const rows = dialog.locator(".found li button");
  const at = async (): Promise<number> =>
    rows.evaluateAll((all) =>
      all.findIndex((row) => row.getAttribute("aria-current") === "true"),
    );
  const last = (await rows.count()) - 1;
  expect(last).toBeGreaterThan(10);
  await page.keyboard.press("PageDown");
  const first = await at();
  expect(first).toBeGreaterThan(2);
  expect(first).toBeLessThan(last);
  await expect(rows.nth(first)).toBeInViewport();
  for (let pages = 0; pages < last; pages += 1) {
    await page.keyboard.press("PageDown");
  }
  // At the end it stays there, and does not start over.
  expect(await at()).toBe(last);
  await page.keyboard.press("PageUp");
  expect(await at()).toBeLessThan(last);
  for (let pages = 0; pages < last; pages += 1) {
    await page.keyboard.press("PageUp");
  }
  expect(await at()).toBe(0);
});

test("UX-132 every project and section on Everything ends in a line that adds to it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Rope Walk");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Hemp");
  await page.keyboard.press("Enter");
  await page.goto("/#/everything");
  const region = (name: string): Locator =>
    page.locator(".view").getByRole("region", { name, exact: true });
  // Neither has a task yet, and both are there to add to.
  await page.getByRole("button", { name: "Add Task to Rope Walk" }).click();
  await page.keyboard.type("Oil the winch");
  await page.keyboard.press("Enter");
  await expect(region("Rope Walk").locator("li.task")).toHaveText(
    /Oil the winch/,
  );
  await page.getByRole("button", { name: "Add Task to Hemp" }).click();
  await page.keyboard.type("Comb the fibers");
  await page.keyboard.press("Enter");
  await expect(region("Hemp").locator("li.task")).toHaveText(/Comb the fibers/);
  // Other tests folded some of the projects, and a folded one shows its name alone.
  const unfolded = page.locator(
    ".view .group .section-fold[aria-expanded=true]",
  );
  await expect(page.locator(".view .group > .add-stop")).toHaveCount(
    await unfolded.count(),
  );

  // What is in a project is a step in from its name.
  const edge = async (what: Locator): Promise<number> =>
    (await Steps.across(what)).start;
  const project = await edge(region("Rope Walk").getByRole("heading"));
  const section = await edge(region("Hemp").getByRole("heading"));
  expect(section).toBeGreaterThan(project + 10);
  expect(
    await edge(page.locator("li.task", { hasText: "Oil the winch" })),
  ).toBe(section);
  await page.setViewportSize({ width: 375, height: 740 });
  const narrow = await edge(region("Rope Walk").getByRole("heading"));
  expect(await edge(region("Hemp").getByRole("heading"))).toBe(narrow + 12);
});

test("UX-133 the arrows stop at the lines that add tasks, and Enter types in one", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Tar Barrel");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Pitch");
  await page.keyboard.press("Enter");
  await Steps.capture(page, "Stoke the fire");
  await Steps.blur(page);
  const own = page.getByRole("group", { name: "Adding to Tar Barrel" });
  const pitch = page.getByRole("group", { name: "Adding to Pitch" });
  const rows = page.locator(".view li.task");
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(own).toBeFocused();
  await expect(page.locator(".view .task.selected")).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(pitch).toBeFocused();
  await page.keyboard.press("Enter");
  const line = page.getByRole("textbox", { name: "New Task in Pitch" });
  await expect(line).toBeFocused();
  await page.keyboard.type("Warm the pitch");
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(2);
  // An empty line lets the arrows go on, and one with something in it does not.
  await page.keyboard.press("ArrowUp");
  await expect(rows.filter({ hasText: "Warm the pitch" })).toHaveClass(
    /selected/,
  );
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Half");
  await page.keyboard.press("ArrowUp");
  await expect(line).toBeFocused();
  await line.clear();
  // Escape goes back to the line, and then to nothing.
  await page.keyboard.press("Escape");
  await expect(pitch).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(pitch).not.toBeFocused();

  // A line that is clicked takes the keys from the task pressed before.
  await Steps.light(rows.first());
  await page.getByRole("textbox", { name: "Add Task", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(own).toBeFocused();
  await expect(page.locator(".view .task.selected")).toHaveCount(0);
  await page.keyboard.press("Delete");
  await page.keyboard.press("e");
  await page.keyboard.press("ArrowUp");
  await expect(rows.first()).toHaveClass(/selected/);
  await expect(rows).toHaveCount(2);
});

test("UX-134 Enter edits the title of a task in its row", async ({ page }) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Name Plates");
  await Steps.capture(page, "Paint the bow");
  await Steps.capture(page, "Paint the stern");
  await Steps.blur(page);
  const rows = page.locator(".view li.task");
  const box = page.getByRole("textbox", { name: "Title of Paint the bow" });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(box).toBeFocused();
  await page.keyboard.type(" red");
  await page.keyboard.press("Enter");
  await expect(rows.first()).toContainText("Paint the bow red");
  await expect(page.getByRole("textbox", { name: /^Title of/ })).toHaveCount(0);
  await expect(page.locator(".panel")).toHaveCount(0);
  // The keys are still at the task, and Escape leaves the title as it was.
  await expect(rows.first()).toHaveClass(/selected/);
  await page.keyboard.press("Enter");
  await page.keyboard.type(" twice");
  await page.keyboard.press("Escape");
  await expect(rows.first()).toContainText("Paint the bow red");
  await expect(rows.first()).not.toContainText("twice");
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toHaveClass(/selected/);

  // In a table as well.
  await page.keyboard.press("v");
  await page
    .getByRole("group", { name: "Display" })
    .getByLabel("Layout")
    .selectOption("Table");
  await page.keyboard.press("Escape");
  await expect(page.locator(".task-table")).toBeVisible();
  await Steps.blur(page);
  await page.keyboard.press("Enter");
  await page.keyboard.type(" blue");
  await page.keyboard.press("Enter");
  await expect(page.locator(".task-table")).toContainText(
    "Paint the stern blue",
  );
});

test("UX-135 a sub-task is added from the list by key, mouse, and finger", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Block Shop");
  await Steps.capture(page, "Turn the sheaves");
  await Steps.capture(page, "Cut the pins");
  await Steps.blur(page);
  const rows = page.locator(".view li.task");
  const line = page.getByRole("textbox", { name: "New Sub-Task" });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+Q");
  await expect(line).toBeFocused();
  await page.keyboard.type("Pick the wood");
  await page.keyboard.press("Enter");
  // It stays for the next one.
  await page.keyboard.type("Set the lathe");
  await page.keyboard.press("Enter");
  await expect(rows).toHaveText([
    /Turn the sheaves/,
    /Pick the wood/,
    /Set the lathe/,
    /Cut the pins/,
  ]);
  await expect(rows.nth(1)).toHaveClass(/branch/);
  await page.keyboard.press("Escape");
  await expect(line).toHaveCount(0);
  await expect(rows.first()).toHaveClass(/selected/);
  await expect(page.locator(".panel")).toHaveCount(0);

  await rows.last().hover();
  await rows
    .last()
    .getByRole("button", { name: "Add Sub-Task to Cut the pins" })
    .click();
  await page.keyboard.type("Sharpen the saw");
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(5);
  // Left empty, the line goes by itself.
  await page.getByRole("heading", { level: 1 }).click();
  await expect(line).toHaveCount(0);

  // One left unfinished stays, and the key goes back into it; the details take it over.
  await page.keyboard.press("Shift+Q");
  await page.keyboard.type("Half a w");
  await Steps.blur(page);
  await page.keyboard.press("Shift+Q");
  await expect(line).toBeFocused();
  await page.keyboard.type("edge");
  await Steps.open(page.locator(".view li.task", { hasText: "Cut the pins" }));
  await expect(line).toHaveCount(1);
  await expect(page.locator(".panel .new-sub-task")).toHaveCount(1);
  await expect(line).toHaveValue("Half a wedge");
  await line.press("Enter");
  await expect(rows).toHaveCount(6);
  await line.press("Escape");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await Steps.synced(page);

  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto(page.url());
  const held = phone.locator(".view li.task", { hasText: "Cut the pins" });
  // On a short screen the bar comes up under the finger, and letting go presses nothing there.
  await phone.setViewportSize({ width: 375, height: 480 });
  await Finger.hold(phone, held);
  await expect(
    phone.getByRole("toolbar", { name: "Bulk Actions" }).getByRole("status"),
  ).toHaveText("1 Selected");
  await expect(phone.locator(".menu-card")).toHaveCount(0);
  const actions = phone.getByRole("toolbar", { name: "Bulk Actions" });
  await actions.getByRole("button", { name: "Edit" }).tap();
  await actions.getByRole("button", { name: "Add sub-task" }).tap();
  await expect(
    phone.getByRole("textbox", { name: "New Sub-Task" }),
  ).toBeFocused();
  await phone.keyboard.type("Grease them");
  await phone.keyboard.press("Enter");
  await expect(
    phone.locator(".view li.task.branch", { hasText: "Grease them" }),
  ).toBeVisible();
  await close();
});

test("UX-136 quick add goes where the keys are, and after Escape where the page is", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Sail Plan");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Reefs");
  await page.keyboard.press("Enter");
  await Steps.capture(page, "Measure the luff /Reefs");
  await page.goto("/#/everything");
  const row = page.locator(".view li.task", { hasText: "Measure the luff" });
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const line = dialog.getByRole("textbox", { name: "New Task" });
  // The pointer only happens to be somewhere, so it does not decide.
  await row.hover();
  await page.keyboard.press("q");
  await expect(line).toHaveValue("#Inbox ");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // A press highlights it on purpose.
  await Steps.light(row);
  await page.keyboard.press("q");
  await expect(line).toHaveValue("#Sail Plan /Reefs ");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(row).toHaveClass(/selected/);

  // Escape leaves the task; this page has no project of its own, so the Inbox is meant.
  await page.keyboard.press("Escape");
  await expect(page.locator(".view .task.selected")).toHaveCount(0);
  await page.keyboard.press("q");
  await expect(line).toHaveValue("#Inbox ");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // A heading says where as well, and the command in Search does the same as the key.
  await Steps.light(row);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(
    page.locator(".view").getByRole("heading", { name: "Sail Plan" }),
  ).toBeFocused();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Add a Task");
  await page.keyboard.press("Enter");
  await expect(line).toHaveValue("#Sail Plan ");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // A task with two labels stands in two groups, and the keys stop at it in the first that is not folded.
  await Steps.newProject(page, "Twice Told");
  await Steps.capture(page, "Splice the line @astern @bows");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByLabel("Group By").selectOption({ label: "Label" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "bows" })).toBeVisible();
  await Steps.blur(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".view .task.selected")).not.toHaveCount(0);
  await page.keyboard.press("q");
  await expect(line).toHaveValue("#Twice Told @astern ");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Show Tasks in @astern" }).click();
  await Steps.blur(page);
  await page.keyboard.press("Escape");
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(page.locator(".view .task.selected")).toHaveCount(1);
  await page.keyboard.press("q");
  await expect(line).toHaveValue("#Twice Told @bows ");
  await page.keyboard.press("Escape");
});

/** Falls behind, and catches up. */
class Late {
  /** The date some days before today, as a person may type it. */
  static ago(days: number): string {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)
      .toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
      .replace(",", "");
  }

  /** Open one of the views by day, and give its rows. */
  static async open(page: Page, view: "today" | "upcoming"): Promise<Locator> {
    await page.goto(`/#/${view}`);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: view === "today" ? "Today" : "Upcoming",
      }),
    ).toBeVisible();
    return page.locator(".view li.task");
  }

  /** The part of a view under one heading. */
  static group(page: Page, name: string): Locator {
    return page.locator(".view").getByRole("region", { name });
  }

  /** Open Today with nothing on it but some tasks. */
  static async only(page: Page, ...lines: readonly string[]): Promise<Locator> {
    await Accounts.signIn(page);
    await Late.clear(page);
    await page.goto("/#/inbox");
    for (const line of lines) {
      await Steps.capture(page, line);
    }
    return Late.open(page, "today");
  }

  /** The three late tasks that catching up is tried on. */
  static three(): readonly [string, string, string] {
    return [
      `Scrape the hull ${Late.ago(12)}`,
      "Order the paint yesterday p1",
      `Renew the papers {${Late.ago(2)}}`,
    ];
  }

  /** Delete everything that earlier tests left for today, so that a test has the day to itself. */
  static async clear(page: Page): Promise<void> {
    const rows = await Late.open(page, "today");
    await Steps.synced(page);
    const count = await rows.count();
    if (count === 0) {
      return;
    }
    await Steps.blur(page);
    await Steps.light(rows.first());
    // After each, the next one is highlighted.
    for (let left = count - 1; left >= 0; left -= 1) {
      await page.keyboard.press("Delete");
      await expect(rows).toHaveCount(left);
    }
  }
}

test("UX-138 Today shows deadlines, and the most urgent first", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Late.clear(page);
  await Steps.newProject(page, "Dry Dock");
  for (const line of [
    `Scrape the hull ${Late.ago(12)}`,
    "Order the paint yesterday p1",
    "Ring the yard today 5pm",
    "Book the crane today p1",
    "Pay the fees {today}",
    `Renew the papers {${Late.ago(2)}}`,
    "Send the forms {tomorrow}",
  ]) {
    await Steps.capture(page, line);
  }
  await Late.open(page, "today");
  const titles = (name: string): Locator =>
    Late.group(page, name).locator("li.task");
  await expect(titles("Overdue")).toHaveText([
    /Order the paint/,
    /Renew the papers.*2 days late/,
    /Scrape the hull.*12 days late/,
  ]);
  await expect(titles("Today ·")).toHaveText([
    /Book the crane/,
    /Pay the fees/,
    /Ring the yard/,
  ]);

  // What is only due by a day stands on that day in Upcoming, where what is late waits folded.
  await Late.open(page, "upcoming");
  await expect(titles("Tomorrow ·")).toContainText(["Send the forms"]);
  await expect(titles("Overdue")).toHaveCount(0);
  await page.getByRole("button", { name: "Show Tasks in Overdue" }).click();
  await expect(titles("Overdue")).toHaveCount(3);
  await page.reload();
  await expect(titles("Overdue")).toHaveCount(3);
  await page.getByRole("button", { name: "Show Tasks in Overdue" }).click();
  await expect(titles("Overdue")).toHaveCount(0);
});

test("UX-139 everything late gets another day at once, but for missed deadlines", async ({
  page,
}) => {
  await Late.only(page, ...Late.three());
  const overdue = Late.group(page, "Overdue").locator("li.task");
  await expect(overdue).toHaveCount(3);
  await page.getByRole("button", { name: "Reschedule All" }).click();
  await page
    .locator(".overdue-tools .menu-card")
    .getByRole("button", { name: /^Tomorrow/ })
    .click();
  await expect(page.locator(".toast")).toContainText(
    "Rescheduled 2 tasks; left 1 whose deadline or repeat ends first",
  );
  await expect(overdue).toHaveText([/Renew the papers/]);
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(overdue).toHaveCount(3);

  // By project, nothing late has a heading of its own, and the buttons are above the list.
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const grouping = page.getByLabel("Group By");
  await grouping.selectOption("project");
  await page.keyboard.press("Escape");
  await expect(page.locator(".overdue-bar")).toContainText("Reschedule");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await grouping.selectOption("default");
  await page.keyboard.press("Escape");
  await expect(page.locator(".overdue-bar")).toHaveCount(0);
});

test("UX-140 a review goes through what is late, by keys or by touch", async ({
  page,
  browser,
}) => {
  await Late.only(page, ...Late.three());
  await Steps.blur(page);
  await page.getByRole("button", { name: "Reschedule One by One" }).click();
  const review = page.getByRole("region", { name: "Overdue, One by One" });
  // A missed deadline comes first.
  await expect(review).toContainText("Renew the papers");
  await expect(review).toContainText("Its deadline has passed");
  await expect(review).toContainText("3 to go");
  await expect(review.getByRole("button", { name: "Today" })).toBeFocused();
  await expect(page.locator(".view .task.selected")).toContainText(
    "Renew the papers",
  );
  // Another day answers it, though its deadline stays missed.
  await review.getByRole("button", { name: "Tomorrow" }).press("Enter");
  await expect(review).toContainText("Order the paint");
  await review.getByRole("button", { name: "Tomorrow" }).press("Enter");
  await expect(review).toContainText("Scrape the hull");
  await expect(review.getByRole("button", { name: "Tomorrow" })).toBeFocused();
  await expect(review).toContainText("the last one");
  await review.getByRole("button", { name: "Done" }).click();
  await expect(review).toHaveCount(0);

  const { phone, close } = await Doings.openPhone(browser);
  await Late.open(phone, "today");
  await phone.getByRole("button", { name: "Reschedule One by One" }).tap();
  const small = phone.getByRole("region", { name: "Overdue, One by One" });
  await expect(small).toContainText("Renew the papers");
  await small.getByRole("button", { name: "Complete", exact: true }).tap();
  await expect(small).toContainText("Scrape the hull");
  await small.getByRole("button", { name: "Remove Date" }).tap();
  await expect(small).toHaveCount(0);
  await expect(Late.group(phone, "Overdue")).toHaveCount(0);
  await Steps.synced(phone);
  await close();
});

test("UX-140 a review's keys are for its task", async ({ page }) => {
  const rows = await Late.only(
    page,
    `Coil the ropes ${Late.ago(5)} p4`,
    "Grease the winch yesterday p1",
    "Wind the clock every day 9am",
    `Air the sails every day {${Late.ago(3)}}`,
  );
  const row = (title: string): Locator => rows.filter({ hasText: title });
  const review = page.getByRole("region", { name: "Overdue, One by One" });
  // One task was marked and another was highlighted before the review.
  await Steps.light(row("Wind the clock"));
  await page.keyboard.press("x");
  await Steps.light(row("Coil the ropes"));
  await page.getByRole("button", { name: "Reschedule One by One" }).click();
  await expect(review).toContainText("Air the sails");

  // Completing a task whose deadline stays missed is an answer: it is not asked for twice.
  await review.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(review).toContainText("Grease the winch");
  await page.keyboard.press("Delete");
  await expect(row("Grease the winch")).toHaveCount(0);
  await expect(row("Coil the ropes")).toHaveCount(1);
  await expect(row("Wind the clock")).toHaveCount(1);
  await expect(review).toContainText("Coil the ropes");
  await expect(review).toContainText("the last one");

  // An open date field goes with the task it is for.
  await review.getByRole("button", { name: "Pick a Date" }).click();
  await page.keyboard.type("tomorrow");
  await expect(review.getByRole("textbox")).toHaveValue("tomorrow");
  const other = await page.context().newPage();
  await other.goto("/#/today");
  await other
    .locator("li.task", { hasText: "Coil the ropes" })
    .getByRole("checkbox")
    .click();
  await expect(
    other.locator("li.task", { hasText: "Coil the ropes" }),
  ).toHaveCount(0);
  await Steps.synced(other);
  await other.close();
  // As on coming back to the window.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(row("Coil the ropes")).toHaveCount(0);
  await expect(page.locator(".review .menu-card")).toHaveCount(0);
});

test("UX-140 a review asks about each task once", async ({ page }) => {
  const rows = await Late.only(
    page,
    `Patch the dinghy ${Late.ago(4)} {${Late.ago(2)}}`,
    "Splice the line yesterday p1",
    `Wind the horn every day 9am starting ${Late.ago(3)} p2`,
    `Bank the fire every day starting ${Late.ago(3)} p2`,
    `Rig the mast ${Late.ago(6)} p3`,
    "Stow the gear yesterday p4",
  );
  const row = (title: string): Locator => rows.filter({ hasText: title });
  const review = page.getByRole("region", { name: "Overdue, One by One" });
  await page.getByRole("button", { name: "Reschedule One by One" }).click();
  // Without its deadline the task is still late, but it had its answer.
  await expect(review).toContainText("Patch the dinghy");
  await review.getByRole("button", { name: "Remove Deadline" }).click();
  await expect(review).toContainText("Splice the line");
  await expect(review).toContainText("5 to go");

  // The pointer passes another task before the key.
  await row("Stow the gear").hover();
  await page.keyboard.press("Delete");
  await expect(row("Splice the line")).toHaveCount(0);
  await expect(row("Stow the gear")).toHaveCount(1);

  // The key for the date opens the review's own field, which keeps the time and the repeat.
  await expect(review).toContainText("Wind the horn");
  await page.keyboard.press("d");
  await expect(page.locator(".panel")).toHaveCount(0);
  await page.keyboard.type("tomorrow");
  await page.keyboard.press("Enter");
  await expect(review).toContainText("Bank the fire");

  // Without its repeat, it had its answer too.
  await page.keyboard.press("d");
  await review
    .getByLabel("Repeat")
    .first()
    .selectOption({ label: "Does Not Repeat" });
  await expect(review).toContainText("Rig the mast");

  // Another device completes the task while a button is held down: letting go is not for the next one.
  const remove = review.getByRole("button", { name: "Delete" });
  await remove.hover();
  await page.mouse.down();
  await page.keyboard.press("Control");
  const other = await page.context().newPage();
  await other.goto("/#/today");
  const same = other.locator("li.task", { hasText: "Rig the mast" });
  await same.getByRole("checkbox").click();
  await expect(same).toHaveCount(0);
  await Steps.synced(other);
  await other.close();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(review).toContainText("Stow the gear");
  await page.keyboard.press("Shift");
  await remove.hover();
  await page.mouse.up();
  await review.getByRole("button", { name: "Keep as Is" }).click();
  await expect(review).toContainText("That was the last one.");
  await expect(row("Stow the gear")).toHaveCount(1);

  await Late.open(page, "upcoming");
  const wound = Late.group(page, "Tomorrow ·").locator("li.task", {
    hasText: "Wind the horn",
  });
  await expect(wound).toContainText("9am");
  await wound.click({ button: "right" });
  await expect(
    page.getByText("Skip to next date", { exact: true }),
  ).toBeVisible();
});

test("UX-141 a repeating task skips to its next date without being completed", async ({
  page,
}) => {
  await Accounts.signIn(page);
  const rows = await Late.open(page, "today");
  await Steps.capture(page, "Pump the bilge every day");
  const row = rows.filter({ hasText: "Pump the bilge" });
  await row.click({ button: "right" });
  await page.getByText("Skip to next date", { exact: true }).click();
  await expect(row).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText(
    "Skipped to the next date",
  );
  await page.goto("/#/completed");
  await expect(page.locator("main").getByText("Pump the bilge")).toHaveCount(0);
  await Late.open(page, "upcoming");
  await expect(
    Late.group(page, "Tomorrow ·").locator("li.task", {
      hasText: "Pump the bilge",
    }),
  ).toHaveCount(1);
});

test("UX-141 several repeating tasks skip together by touch", async ({
  page,
  browser,
}) => {
  await Late.only(
    page,
    "Pump the tank every day",
    "Check the lamps every day",
    "Call the pilot today",
  );
  await Steps.synced(page);
  const { phone, close } = await Doings.openPhone(browser);
  const rows = await Late.open(phone, "today");
  const bar = phone.locator(".bulk-bar");
  await Finger.hold(phone, rows.filter({ hasText: "Call the pilot" }));
  await bar.getByRole("button", { name: "Edit" }).tap();
  await expect(bar.getByRole("button", { name: "Schedule…" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Skip" })).toHaveCount(0);
  // The sheet lies over the bar, and a tap beside it closes it.
  await phone.touchscreen.tap(20, 20);
  await expect(bar.locator(".menu-card")).toHaveCount(0);
  await rows.filter({ hasText: "Pump the tank" }).locator(".task-body").tap();
  await rows.filter({ hasText: "Check the lamps" }).locator(".task-body").tap();
  await bar.getByRole("button", { name: "Edit" }).tap();
  await bar.getByRole("button", { name: "Skip" }).tap();
  await expect(rows).toHaveCount(1);
  await expect(phone.locator(".toast")).toContainText("2 tasks");
  await phone.locator(".toast").getByRole("button", { name: "Undo" }).tap();
  await expect(rows).toHaveCount(3);
  await Steps.synced(phone);
  await close();
});

test("UX-148 a repeating task goes on from the earlier day it was done, by menu or by key", async ({
  page,
}) => {
  await Late.only(
    page,
    `Descale the kettle every! 7 days starting ${Late.ago(9)}`,
  );
  const row = page.locator(".view li.task", { hasText: "Descale the kettle" });
  await row.click({ button: "right" });
  await page.getByRole("button", { name: "Completed earlier…" }).click();
  const card = page.locator(".context-menu .menu-card");
  await expect(card.getByText("When Was It Done?")).toBeVisible();
  await Steps.isOnScreen(page, card);
  await card.getByRole("button", { name: "2 Days Ago" }).click();
  await expect(page.locator(".toast")).toContainText("; next on");
  await expect(row).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Undo" }).click();
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("9 days late");

  // The arrows walk over the days, and stop at today.
  await Steps.blur(page);
  await Steps.light(row);
  await page.keyboard.press("Shift+E");
  const days = card.getByRole("group", { name: "Days" });
  await days.locator("button.today").focus();
  await page.keyboard.press("ArrowLeft");
  const yesterday = days.locator("button[tabindex='0']");
  await expect(yesterday).toBeFocused();
  const name = await yesterday.getAttribute("aria-label");
  expect(name).not.toBe(
    await days.locator("button.today").getAttribute("aria-label"),
  );
  await page.keyboard.press("ArrowDown");
  await expect(yesterday).toBeFocused();
  await expect(yesterday).toHaveAttribute("aria-label", name ?? "");
  await page.keyboard.press("Escape");

  // Done so long ago that the next date has passed as well.
  await Steps.blur(page);
  await Steps.light(row);
  await page.keyboard.press("O");
  await page.getByRole("button", { name: "More for This Task" }).click();
  await page.getByRole("button", { name: "Completed earlier…" }).click();
  await Steps.isOnScreen(page, page.locator(".done-earlier"));
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await Steps.light(row);
  await page.keyboard.press("Shift+E");
  await expect(card.getByRole("textbox", { name: "Type a Day" })).toBeFocused();
  await page.keyboard.type("8 days ago");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText("Completed 1 task on");
  await expect(row).toContainText("Yesterday");
  await Steps.synced(page);
});

test("UX-148 an earlier day is given by touch, for one open task or several", async ({
  page,
  browser,
}) => {
  await Late.only(
    page,
    `Rinse the filter every! 7 days starting ${Late.ago(9)}`,
    "Sweep the deck today",
  );
  await Steps.synced(page);
  const { phone, close } = await Doings.openPhone(browser);
  const rows = await Late.open(phone, "today");
  await rows
    .filter({ hasText: "Rinse the filter" })
    .locator(".task-body")
    .tap();
  await phone.getByRole("button", { name: "More for This Task" }).tap();
  await phone.getByRole("button", { name: "Completed earlier…" }).tap();
  await Steps.isOnScreen(
    phone,
    phone.getByRole("button", { name: "When Due" }),
  );
  await phone.getByRole("button", { name: "When Due" }).tap();
  await expect(phone.locator(".toast")).toContainText("; next on");
  await phone.locator(".toast").getByRole("button", { name: "Undo" }).tap();
  await expect(phone.locator(".toast")).toContainText("Undid");
  await phone.getByRole("button", { name: "Close", exact: true }).tap();
  await Finger.hold(phone, rows.filter({ hasText: "Rinse the filter" }));
  await rows.filter({ hasText: "Sweep the deck" }).locator(".task-body").tap();
  const bar = phone.locator(".bulk-bar");
  await bar.getByRole("button", { name: "Edit" }).tap();
  await bar.getByRole("button", { name: "Completed earlier…" }).tap();
  await Steps.isOnScreen(phone, phone.locator(".done-earlier"));
  await bar.getByRole("button", { name: "2 Days Ago" }).tap();
  await expect(rows).toHaveCount(0);
  await expect(phone.locator(".toast")).toContainText("Completed 2 tasks on");
  await Steps.synced(phone);
  await close();
});

test("UX-142 what to focus on today stands first, by key, menu, or finger, and is offered when wanted", async ({
  page,
  browser,
}) => {
  const rows = await Late.only(
    page,
    "Ring the yard today 5pm",
    "Book the crane today p1",
    "Pay the fees {today}",
  );
  const offer = page.getByRole("region", { name: "Suggested Focus" });
  await expect(rows).toHaveCount(3);
  await expect(offer).toHaveCount(0);
  const wanted = (await Steps.openSettings(page, "General")).getByRole(
    "checkbox",
    { name: "Suggest Tasks to Focus On" },
  );
  await expect(wanted).toHaveAccessibleDescription(/top of Today/);
  await wanted.check();
  await page.goto("/#/today");
  await expect(offer).toContainText("Pay the fees");
  await expect(offer).toContainText("Book the crane");
  await offer.getByRole("button", { name: "Add to Focus" }).click();
  const focus = Late.group(page, "Focus").locator("li.task");
  await expect(focus).toHaveText([/Book the crane/, /Pay the fees/]);
  await expect(offer).toHaveCount(0);

  await Steps.light(rows.filter({ hasText: "Ring the yard" }));
  await page.keyboard.press("f");
  await expect(focus).toHaveCount(3);
  await rows.filter({ hasText: "Pay the fees" }).click({ button: "right" });
  await page.getByText("Remove from today’s focus", { exact: true }).click();
  await expect(focus).toHaveText([/Book the crane/, /Ring the yard/]);
  // A priority is another matter.
  await expect(
    rows.filter({ hasText: "Ring the yard" }).getByRole("checkbox"),
  ).toHaveClass(/p4/);

  // The other device shows the same, and a swipe can do it there.
  const appearance = await Steps.openSettings(page, "General");
  const swipe = appearance.getByLabel("Swipe Right");
  await swipe.selectOption({ label: "Focus" });
  await Steps.synced(page);
  const { phone, close } = await Doings.openPhone(browser);
  const small = await Late.open(phone, "today");
  await expect(Late.group(phone, "Focus").locator("li.task")).toHaveCount(2);
  await Finger.swipe(phone, small.filter({ hasText: "Pay the fees" }), 160);
  await expect(Late.group(phone, "Focus").locator("li.task")).toHaveCount(3);
  // The same swipe takes it out again.
  await Finger.swipe(phone, small.filter({ hasText: "Pay the fees" }), 160);
  await expect(Late.group(phone, "Focus").locator("li.task")).toHaveCount(2);
  await Steps.synced(phone);
  await close();
  await swipe.selectOption({ label: "Schedule" });
  await wanted.uncheck();
});

test("UX-143 Today says how much time its tasks take together", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Late.open(page, "today");
  await expect(page.locator(".planned-time")).toHaveCount(0);
  await Steps.capture(page, "Sand the deck today for 90 minutes");
  await Steps.capture(page, "Oil the deck today for 45 minutes");
  await expect(page.locator(".planned-time")).toHaveText(
    /^Your 2 tasks with a duration take 2h 15m together(; \d+ more have? none|; 1 more has none)?\.$/,
  );
});

test("UX-155 a key changes one field beside its row, and one Escape is back in the list", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Tide Gauge");
  await Steps.capture(page, "Read the gauge");
  await Steps.blur(page);
  const row = page.locator(".view li.task", { hasText: "Read the gauge" });
  const card = page.getByRole("dialog", { name: "Change Read the gauge" });
  await page.keyboard.press("ArrowDown");
  await expect(row).toHaveClass(/selected/);
  await page.keyboard.press("d");
  await expect(card).toBeVisible();
  await expect(page.locator(".panel")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(row).toHaveClass(/selected/);

  await page.keyboard.press("d");
  await page.keyboard.type("tomorrow");
  await page.keyboard.press("Enter");
  await expect(row).toContainText("Tomorrow");
  await expect(card).toHaveCount(0);
  await expect(page.locator(".panel")).toHaveCount(0);
  await page.keyboard.press("l");
  await page.keyboard.type("ebb");
  await page.keyboard.press("Enter");
  await expect(row).toContainText("@ebb");
  // With a button gone from under the keys, they are still not for the list.
  await card.getByRole("button", { name: /Remove.*ebb/ }).press("Enter");
  await expect(row).not.toContainText("@ebb");
  await page.keyboard.press("e");
  await expect(row).toHaveCount(1);
  await expect(card.locator(".menu-card input").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);

  // While the task is open its own field is meant.
  await page.keyboard.press("o");
  await expect(page.locator(".panel")).toBeVisible();
  await page.keyboard.press("d");
  await expect(
    page.locator('.panel [data-field="due"] .menu-card'),
  ).toBeVisible();
  await expect(card).toHaveCount(0);
});

test("UX-150 Back closes what is open first, and an unfinished task is pointed out", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Slipway");
  await page.goto("/#/today");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const line = dialog.getByRole("textbox", { name: "New Task" });
  const notice = page.getByRole("region", { name: "Unfinished Task" });
  await page.keyboard.press("q");
  await line.pressSequentially("Scrub the keel");
  await expect(notice).toHaveCount(0);
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#\/today$/);
  await expect(notice).toContainText("Scrub the keel");

  // It is still there after the page is loaded again, and Continue goes on with it.
  await page.reload();
  await expect(notice).toContainText("Scrub the keel");
  await notice.getByRole("button", { name: "Continue" }).click();
  await expect(line).toHaveValue(/Scrub the keel$/);
  await expect(notice).toHaveCount(0);
  await line.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(notice).toHaveCount(0);

  // So is a line left in a list; Discard is the end of it.
  await page
    .getByRole("navigation", { name: "Projects" })
    .getByRole("link", { name: "Slipway", exact: true })
    .click();
  // Today has such a line too, so the project has to be there first.
  await expect(
    page.getByRole("heading", { level: 1, name: "Slipway" }),
  ).toBeVisible();
  const inList = page.getByRole("textbox", { name: "Add Task" });
  await inList.fill("Order new timber");
  await page.goto("/#/today");
  await expect(notice).toContainText("Order new timber");
  await notice.getByRole("button", { name: "Continue" }).click();
  await expect(inList).toHaveValue("Order new timber");
  await page.goto("/#/today");
  await notice.getByRole("button", { name: "Discard" }).click();
  await expect(notice).toHaveCount(0);
  await page.goBack();
  await expect(inList).toHaveValue("");
});

test("UX-150 an unfinished sub-task goes on in a new task when its own is gone, and so in every tab", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Paint Locker");
  await Steps.capture(page, "Paint the hull");
  const row = page.locator(".view li.task", { hasText: "Paint the hull" });
  const panel = page.locator(".panel");
  await Steps.open(row);
  await panel.getByRole("button", { name: "Add a sub-task" }).click();
  await page.keyboard.type("Buy red lead");
  await page.keyboard.press("Escape");
  await panel.getByRole("button", { name: "Close" }).first().click();
  const notice = page.getByRole("region", { name: "Unfinished Task" });
  await expect(notice).toContainText("Buy red lead");
  await Steps.light(row);
  await page.keyboard.press("Delete");
  await expect(row).toHaveCount(0);
  await notice.getByRole("button", { name: "Continue" }).click();
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const line = dialog.getByRole("textbox", { name: "New Task" });
  await expect(line).toHaveValue("Buy red lead");

  // Discarded in another tab, it is not left behind in this one when its line closes.
  const other = await page.context().newPage();
  await other.goto("/#/today");
  const there = other.getByRole("region", { name: "Unfinished Task" });
  // It is being typed in the first tab, so it is not left behind.
  await expect(
    other.getByRole("heading", { level: 1, name: "Today" }),
  ).toBeVisible();
  await other.waitForTimeout(500);
  await expect(there).toHaveCount(0);
  await page.goBack();
  await expect(notice).toContainText("Buy red lead");
  await expect(there).toContainText("Buy red lead");
  await there.getByRole("button", { name: "Discard" }).click();
  await expect(there).toHaveCount(0);
  await expect(notice).toHaveCount(0);

  // Another new task that is being typed is not disturbed by one left behind.
  await page.keyboard.press("q");
  await line.pressSequentially("Scrape the barnacles");
  await page.keyboard.press("Escape");
  await expect(notice).toContainText("Scrape the barnacles");
  const inList = page.getByRole("textbox", { name: "Add Task" });
  await inList.pressSequentially("Grease the winch");
  await expect(notice).toHaveCount(0);
  await expect(there).toContainText("Scrape the barnacles");
  await inList.fill("");
  await Steps.blur(page);
  await notice.getByRole("button", { name: "Discard" }).click();
  await expect(there).toHaveCount(0);
  await other.close();
});

test("UX-192 a key adds a task right below the highlighted one, and the next below that", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Ropewalk");
  await Steps.capture(page, "Comb the hemp");
  await Steps.capture(page, "Tar the yarn");
  const titles = page.locator(".view .task-title");
  const row = page.locator(".view li.task", { hasText: "Comb the hemp" });
  await Steps.light(row);
  await page.keyboard.press("n");
  const line = page.getByRole("textbox", { name: /^New Task Below/ });
  await expect(line).toBeFocused();
  await page.keyboard.type("Spin the yarn p2");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Lay the strands");
  await page.keyboard.press("Enter");
  await expect(titles).toHaveText([
    "Comb the hemp",
    "Spin the yarn",
    "Lay the strands",
    "Tar the yarn",
  ]);
  // Left empty it goes, and the keys are back in the list.
  await page.keyboard.press("Escape");
  await expect(line).toHaveCount(0);

  // What is under a task stays with it, and beside a sub-task comes another.
  await Steps.light(row);
  await page.keyboard.press("Shift+Q");
  await page.keyboard.type("Oil the comb");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await Steps.light(row);
  await page.keyboard.press("n");
  await page.keyboard.type("Sweep the floor");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const under = page.locator(".view li.task.branch");
  await Steps.light(under.first());
  await page.keyboard.press("n");
  await page.keyboard.type("Clean the comb");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(under).toHaveText([/Oil the comb/, /Clean the comb/]);
  await expect(titles).toHaveText([
    "Comb the hemp",
    "Oil the comb",
    "Clean the comb",
    "Sweep the floor",
    "Spin the yarn",
    "Lay the strands",
    "Tar the yarn",
  ]);

  // Left unfinished, it goes on where it was.
  await Steps.light(page.locator(".view li.task", { hasText: "Lay the" }));
  await page.keyboard.press("n");
  await page.keyboard.type("Wax the rope");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Coil the rope");
  await page.goto("/#/today");
  await page
    .getByRole("region", { name: "Unfinished Task" })
    .getByRole("button", { name: "Continue" })
    .click();
  await expect(line).toHaveValue("Coil the rope");
  await expect(line).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(titles.nth(6)).toHaveText("Wax the rope");
  await expect(titles.nth(7)).toHaveText("Coil the rope");
  const at = new URL(page.url()).hash;
  await Steps.synced(page);

  // The next ones are in order where they are, also when they are not in the list at hand.
  await page.goto("/#/today");
  await Steps.capture(page, "Oil the capstan #Ropewalk");
  await Steps.light(page.locator(".view li.task", { hasText: "the capstan" }));
  await page.keyboard.press("n");
  await page.keyboard.type("Order the tar tomorrow");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Order the hemp tomorrow");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.goto(`/${at}`);
  await expect(titles.nth(10)).toHaveText("Order the tar");
  await expect(titles.nth(11)).toHaveText("Order the hemp");

  // A finger has it in the menu of the task's row.
  await row.click({ button: "right" });
  await page.getByText("Add task below", { exact: true }).click();
  await expect(line).toBeFocused();
  await page.keyboard.press("Escape");
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto(`/${at}`);
  await expect(phone.locator(".view .task-title")).toHaveCount(12);
  await close();
});

test("UX-193 terms of a filter with a space between them all have to match", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Sail Loft today");
  await Steps.capture(page, "Patch the jib @to-mend today");
  await Steps.capture(page, "Fold the genoa");
  const titles = page.locator(".view .task-title");
  const find = async (query: string): Promise<void> => {
    await page.goto(`/#/query/${encodeURIComponent(query)}`);
  };
  await find("#Sail Loft today @to-mend");
  await expect(titles).toHaveText(["Patch the jib"]);
  await find("@to-mend #Sail Loft today !p1 today");
  await expect(titles).toHaveText(["Patch the jib"]);
  // The name of the project has a word in it that is a filter, too.
  await find("#Sail Loft today");
  await expect(titles).toHaveCount(2);
  await find('#"Sail Loft today" !@to-mend');
  await expect(titles).toHaveText(["Fold the genoa"]);
});

test("UX-194 selecting with Shift draws no box around a title, nor around a task the keys are not at", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Net Store");
  for (const title of ["Mend the seine", "Dry the trawl", "Count the floats"]) {
    await Steps.capture(page, title);
  }
  await Steps.blur(page);
  const rows = page.locator(".view li.task");
  await page.keyboard.down("Shift");
  for (const at of [0, 2, 1]) {
    await rows.nth(at).locator(".task-body").click();
  }
  await page.keyboard.up("Shift");
  await expect(page.locator(".bulk-bar")).toContainText("3 Selected");
  // A key pressed meanwhile has the browser show where the focus is.
  await page.keyboard.press("Shift");
  const last = rows.nth(1);
  await expect(last).toHaveClass(/selected/);
  await expect(last.locator(".task-body")).toHaveCSS("outline-style", "none");
  await expect(last).toHaveCSS("outline-style", "solid");
  for (const at of [0, 2]) {
    await expect(rows.nth(at)).toHaveCSS("outline-style", "none");
    await expect(rows.nth(at)).toHaveCSS("box-shadow", "none");
  }
  await page.keyboard.press("Escape");
});

test("UX-195 the name of a page, its buttons, and the name of a section stay while the list scrolls", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Rigging Loft");
  await Steps.pressMore(page, "Add section");
  await page.keyboard.type("Shrouds");
  await page.keyboard.press("Enter");
  for (let at = 1; at <= 9; at++) {
    await Steps.capture(page, `Turnbuckle ${String(at)} /Shrouds`);
  }
  // A name too long for its line is cut, so that it covers no more than is known.
  await page.getByRole("button", { name: "Shrouds", exact: true }).click();
  await page.keyboard.type("Shrouds, stays, and all that holds the mast up");
  await page.keyboard.press("Enter");
  const rows = page.locator(".view li.task");
  await expect(rows).toHaveCount(9);
  for (const size of [
    { width: 1280, height: 300 },
    { width: 390, height: 420 },
  ]) {
    await page.setViewportSize(size);
    await Steps.light(rows.last());
    await expect(rows.last()).toBeInViewport();
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    await expect(
      page.getByRole("button", { name: "More", exact: true }),
    ).toBeInViewport({ ratio: 1 });
    const heading = page.locator(".view .group-heading", {
      hasText: "Shrouds",
    });
    await expect(heading).toBeInViewport({ ratio: 1 });
    // What the keys go to on the way up is under them, not behind them.
    for (let at = 7; at >= 0; at--) {
      await page.keyboard.press("ArrowUp");
      const row = rows.nth(at);
      await expect(row).toHaveClass(/selected/);
      await expect
        .poll(async () => {
          const [top, edge] = await Promise.all([
            row.evaluate((one) => one.getBoundingClientRect().top),
            heading.evaluate((one) => one.getBoundingClientRect().bottom),
          ]);
          return top - edge;
        })
        .toBeGreaterThanOrEqual(-1);
    }
  }
  // The card of a menu is over the name of a section.
  await page.setViewportSize({ width: 1280, height: 420 });
  await Steps.light(rows.last());
  await page.getByRole("button", { name: "More", exact: true }).click();
  const card = page.getByRole("group", { name: "More" });
  await expect(card).toBeVisible();
  const isOver = await card.evaluate((one) => {
    const { left, top, width } = one.getBoundingClientRect();
    return [20, 50, 80].every((down) =>
      one.contains(document.elementFromPoint(left + width / 2, top + down)),
    );
  });
  expect(isOver).toBe(true);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 720 });
});

test("UX-196 a task that is open leaves the list room in a narrow window", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Dinghy Park");
  await Steps.capture(page, "Inflate the fenders");
  const row = page.locator(".view li.task");
  const sidebar = page.getByRole("link", { name: "Upcoming" });
  await Steps.open(row);
  for (const width of [1279, 1080, 1079, 900, 760]) {
    await page.setViewportSize({ width, height: 720 });
    const box = await row.boundingBox();
    expect(box?.width, String(width)).toBeGreaterThan(330);
  }
  // The sidebar made room for it, and is back once the task is closed.
  await expect(sidebar).toBeHidden();
  // Only what is wrong with the connection is still said.
  await page.context().setOffline(true);
  await Steps.capture(page, "Coil the painter");
  await expect(page.locator(".connection")).toBeInViewport({ ratio: 1 });
  expect((await row.first().boundingBox())?.width).toBeGreaterThan(330);
  await page.context().setOffline(false);
  await expect(page.locator(".connection")).toHaveCount(0, { timeout: 15_000 });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sidebar).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
});

test("UX-197 the task the keys are at does not look like one that is selected", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Nav Station");
  for (const title of ["Fold the chart", "Sharpen the pencil"]) {
    await Steps.capture(page, title);
  }
  const rows = page.locator(".view li.task");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await rows
      .first()
      .locator(".task-body")
      .click({ modifiers: ["Control"] });
    await Steps.light(rows.last());
    await page.mouse.move(0, 0);
    const clear = "rgba(0, 0, 0, 0)";
    // Filled, without a line; and a line within the row, without a fill.
    await expect(rows.first()).not.toHaveCSS("background-color", clear);
    await expect(rows.first()).toHaveCSS("outline-style", "none");
    await expect(rows.last()).toHaveCSS("background-color", clear);
    await expect(rows.last()).toHaveCSS("outline", /^2px solid /);
    await expect(rows.last()).toHaveCSS("outline-offset", "-2px");
    // Nothing is beside the checkbox of either.
    for (const row of [rows.first(), rows.last()]) {
      expect(
        await row.evaluate((one) => getComputedStyle(one, "::after").content),
      ).toBe("none");
      await expect(row).toHaveCSS("box-shadow", "none");
    }
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  }
});

test("UX-198 a comment says who and when on a line that stays whole, with icons to change it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Log Room");
  await Steps.capture(page, "Write up the crossing");
  await Steps.open(page.locator(".view li.task"));
  const box = page.getByRole("textbox", { name: "Add Comment" });
  await box.fill("Left at dawn");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const comment = page.locator(".comment");
  const edit = comment.getByRole("button", { name: "Edit" });
  await expect(edit).toHaveAttribute("title", "Edit");
  await edit.click();
  await page
    .getByRole("textbox", { name: "Edit Comment" })
    .fill("Left before dawn");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(comment).toContainText("Edited");
  for (const width of [1280, 800, 360]) {
    await page.setViewportSize({ width, height: 720 });
    const [who, time, pencil] = await Promise.all([
      Sheets.boxOf(comment.locator(".comment-author")),
      Sheets.boxOf(comment.locator("time")),
      Sheets.boxOf(edit),
    ]);
    expect(time.height).toBeLessThan(24);
    expect(Math.abs(who.y - time.y)).toBeLessThan(4);
    expect(time.x + time.width).toBeLessThan(pencil.x);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await comment.getByRole("button", { name: "Delete" }).click();
  await expect(comment).toHaveCount(0);
});

test("UX-151 a long line wraps while it is typed", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/today");
  await page.keyboard.press("q");
  const line = page
    .getByRole("dialog", { name: "New Task" })
    .getByRole("textbox", { name: "New Task" });
  const height = async (field: Locator): Promise<number> =>
    (await field.boundingBox())?.height ?? 0;
  const before = await height(line);
  const long =
    "Write to the harbor master about the berth, the crane, the winter storage, and the new rate for the slip tomorrow p2 ";
  await line.pressSequentially(long.repeat(2));
  expect(await height(line)).toBeGreaterThan(before * 1.5);
  // Nothing of it is scrolled out of sight, and Enter still adds the task.
  expect(
    await line.evaluate((field) => field.scrollHeight - field.clientHeight),
  ).toBeLessThanOrEqual(1);
  await line.press("ControlOrMeta+a");
  await page.keyboard.type("Moor");
  expect(await height(line)).toBeCloseTo(before, 0);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Escape");

  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/inbox");
  const small = phone.getByRole("textbox", { name: "Add Task" });
  const low = await height(small);
  await small.fill(
    "Ask the yard for the drawings of the old rudder and tiller",
  );
  expect(await height(small)).toBeGreaterThan(low * 1.5);
  await small.fill("");
  await close();
});

test("UX-152 pressing a sub-task of the open task edits its words, and a button opens it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Chain Locker");
  await Steps.capture(page, "Sort the lines");
  await Steps.open(
    page.locator(".view li.task", { hasText: "Sort the lines" }),
  );
  const panel = page.locator(".panel");
  await panel.getByRole("button", { name: "Add a sub-task" }).click();
  // Enter goes on to the next one, and there is nothing else to fill in.
  await page.keyboard.type("Coil the halyrad");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Whip the ends");
  await page.keyboard.press("Enter");
  await expect(panel.locator("li.task")).toHaveCount(2);
  await page.keyboard.press("Escape");

  const row = panel.locator("li.task").first();
  await row.locator(".task-body").click();
  const title = panel.getByRole("textbox", { name: /Title/ }).last();
  await expect(title).toHaveValue("Coil the halyrad");
  await title.fill("Coil the halyard");
  await title.press("Enter");
  await expect(row).toContainText("Coil the halyard");
  await row.getByRole("button", { name: "Open Coil the halyard" }).click();
  await expect(panel.getByRole("textbox", { name: "Title" })).toHaveValue(
    "Coil the halyard",
  );
});

test("UX-153 a slash searches, but is only a letter while typing", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/inbox");
  await Steps.blur(page);
  const search = page.getByRole("dialog", { name: "Search" });
  await page.keyboard.press("/");
  await expect(search).toBeVisible();
  await expect(page.getByLabel("Search or Run a Command")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(search).toHaveCount(0);
  const line = page.getByRole("textbox", { name: "Add Task" });
  await line.pressSequentially("Either/or");
  await expect(line).toHaveValue("Either/or");
  await expect(search).toHaveCount(0);
  await line.fill("");
});

test("UX-150 Back and Forward go from page to page, whatever was opened on the way", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Lock Keeper");
  await Steps.capture(page, "Oil the sluice gate");
  await page.goto("/#/today");
  const panel = page.locator(".panel");
  // A task found in Search closes with one press.
  await Steps.blur(page);
  await page.keyboard.press("/");
  await page.keyboard.type("sluice");
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("Oil the sluice gate");
  await page.goBack();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/today$/);

  // One that stays open while a link is followed is still open after something else was over it.
  await page.keyboard.press("/");
  await page.keyboard.type("sluice");
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("Oil the sluice gate");
  await page
    .getByRole("link", { name: "Upcoming", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/#\/upcoming$/);
  await page.keyboard.press("q");
  const quickAdd = page.getByRole("dialog", { name: "New Task" });
  await expect(quickAdd).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(quickAdd).toHaveCount(0);
  await expect(page).toHaveURL(/#\/upcoming$/);
  await expect(panel).toContainText("Oil the sluice gate");
  await panel.getByRole("button", { name: "Close" }).first().click();
  await expect(panel).toHaveCount(0);
  await page.goto("/#/today");

  // So does a page that was loaded again while something was open.
  await page.goto("/#/inbox");
  await expect(
    page.getByRole("heading", { level: 1, name: "Inbox" }),
  ).toBeVisible();
  await page.keyboard.press("q");
  await expect(page.getByRole("dialog", { name: "New Task" })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: "Inbox" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog", { name: "New Task" })).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/#\/today$/);

  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/inbox");
  await phone.getByRole("button", { name: "Menu" }).tap();
  await phone.getByRole("link", { name: "Upcoming" }).tap();
  const title = phone.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Upcoming");
  await phone.goBack();
  await expect(title).toHaveText("Inbox");
  await phone.goForward();
  await expect(title).toHaveText("Upcoming");
  await close();
});

test("UX-150 Continue opens the line where the task was typed", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Rigging Shed");
  await Steps.pressMore(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Roof");
  await page.keyboard.press("Enter");
  const notice = page.getByRole("region", { name: "Unfinished Task" });
  const add = page.getByRole("button", { name: "Add Task to Roof" });
  const line = page.getByRole("textbox", { name: "New Task in Roof" });
  await add.click();
  await line.fill("Patch the slates");
  await page.keyboard.press("Escape");
  await expect(line).toHaveCount(0);
  await notice.getByRole("button", { name: "Continue" }).click();
  await expect(line).toBeFocused();
  await expect(line).toHaveValue("Patch the slates");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Clear the gutter");
  await page.keyboard.press("Escape");
  await expect(notice).toContainText("Clear the gutter");

  // With the section gone it goes on in the panel.
  await page
    .locator(".view")
    .getByRole("heading", { name: "Roof" })
    .click({ button: "right" });
  await page.getByText("Delete section", { exact: true }).click();
  await Steps.confirmDelete(page, "Roof");
  await notice.getByRole("button", { name: "Continue" }).click();
  await expect(
    page
      .getByRole("dialog", { name: "New Task" })
      .getByRole("textbox", { name: "New Task" }),
  ).toHaveValue(/Clear the gutter/);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Escape");
});

test("UX-156 a project has a color of its own, the same wherever its name stands", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Dyeworks");
  await Steps.capture(page, "Stir the indigo today");
  const link = page
    .getByRole("navigation", { name: "Projects" })
    .getByRole("link", { name: "Dyeworks" });
  // The hue alone: the sidebar is dark in both themes, so a paint is lighter there.
  const paintOf = async (mark: Locator): Promise<string | undefined> =>
    mark.evaluate(
      (element) =>
        /(?<hue>[\d.]+)\)$/.exec(getComputedStyle(element).color)?.groups?.[
          "hue"
        ],
    );
  const picked = await paintOf(link.locator(".hue .icon"));

  await page.getByRole("button", { name: "More", exact: true }).click();
  // The one color that is never picked by itself.
  await page.getByLabel("Color").selectOption("Red");
  await expect
    .poll(async () => paintOf(link.locator(".hue .icon")))
    .not.toBe(picked);
  const red = await paintOf(link.locator(".hue .icon"));
  await page.keyboard.press("Escape");

  // It stands at the end of the line of details, after the date.
  await page.goto("/#/today");
  const row = page.locator(".view li.task", { hasText: "Stir the indigo" });
  const project = row.locator(".project-name");
  await expect(project).toHaveText("Project Dyeworks");
  expect(await paintOf(project.locator(".hue"))).toBe(red);
  const { end } = await Steps.across(project);
  const edge = await Steps.across(row);
  expect(edge.end - end).toBeLessThan(40);
  await page.goto("/#/everything");
  expect(
    await paintOf(
      page.locator(".group-heading", { hasText: "Dyeworks" }).locator(".hue"),
    ),
  ).toBe(red);
});

test("UX-157 the sub-tasks of what a list finds are there to complete and to add to", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Smokehouse");
  await Steps.capture(page, "Smoke the herring today @smoke");
  await page.goto("/#/label/smoke");
  const rows = page.locator(".view li.task");
  await expect(rows).toHaveCount(1);
  await rows.first().hover();
  await rows
    .first()
    .getByRole("button", { name: /^Add Sub-Task/ })
    .click();
  for (const title of ["Salt it", "Hang it"]) {
    await page.keyboard.type(title);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.press("Escape");
  // They are listed though they have neither the label nor a date.
  await expect(rows).toHaveText([/Smoke the herring/, /Salt it/, /Hang it/]);
  await expect(rows.nth(1)).toHaveClass(/branch/);
  const projects = page.locator(".view .project-name");
  await expect(projects).toHaveCount(1);

  // The project stays where it is while the buttons of the row come and go.
  const before = await Steps.across(projects);
  await rows.first().hover();
  expect(await Steps.across(projects)).toStrictEqual(before);

  await rows.nth(1).getByRole("checkbox").click();
  await expect(rows).toHaveCount(2);
  await rows
    .first()
    .getByRole("button", { name: /^Show Sub-Tasks/ })
    .click();
  await expect(rows).toHaveCount(1);
  await rows
    .first()
    .getByRole("button", { name: /^Show Sub-Tasks/ })
    .click();
  await expect(rows).toHaveCount(2);
  await Steps.synced(page);

  // A finger has a plus on a task that has sub-tasks, without holding it first.
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/today");
  const herring = phone.locator(".view li.task", {
    hasText: "Smoke the herring",
  });
  await herring.getByRole("button", { name: /^Add Sub-Task/ }).tap();
  await phone.keyboard.type("Light the oak");
  await phone.keyboard.press("Enter");
  const added = phone.locator(".view li.task.branch", {
    hasText: "Light the oak",
  });
  await expect(added).toBeVisible();
  await added.getByRole("checkbox").tap();
  await expect(added).toHaveCount(0);
  await close();
});

/** Measures what comes up from the bottom of a phone. */
class Sheets {
  /** Where something is on the page. */
  static async boxOf(
    what: Locator,
  ): Promise<NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>> {
    const box = await what.boundingBox();
    if (box === null) {
      throw new Error("What is measured is not on the page");
    }
    return box;
  }

  /** How far down the page something ends. */
  static async bottomOf(what: Locator): Promise<number> {
    const { y, height } = await Sheets.boxOf(what);
    return Math.round(y + height);
  }
}

test("UX-154 on a phone, what is used most is at the bottom, and cards come up from there", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/inbox");
  await Steps.capture(phone, "Rinse the wetsuits");
  await Steps.blur(phone);
  const { height } = phone.viewportSize() ?? { height: 0 };
  const bar = phone.getByRole("navigation", { name: "Quick Access" });
  const names = ["Today", "Projects", "", "Search", "Menu"];
  await expect(bar.locator("a, button")).toHaveText(names);
  const { width } = phone.viewportSize() ?? { width: 0 };
  for (const [at, each] of (await bar.locator("a, button").all()).entries()) {
    const box = await Sheets.boxOf(each);
    // Five even places, so that the one that adds is in the middle.
    const middle = ((at + 0.5) * width) / names.length;
    expect(Math.abs(box.x + box.width / 2 - middle)).toBeLessThan(1);
    expect(box.y).toBeGreaterThan(height - 64);
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }

  // The Inbox is first under Projects, one more press away.
  await phone.goto("/#/today");
  await bar.getByRole("button", { name: "Projects" }).tap();
  await bar.getByRole("link", { name: "Inbox" }).tap();
  await expect(phone).toHaveURL(/#\/inbox$/);

  // A card comes up from the bottom, as wide as the screen.
  const card = phone.getByRole("group", { name: "Display Options" });
  const display = phone.getByRole("button", { name: "Display", exact: true });
  await display.tap();
  await expect(card).toBeVisible();
  await expect.poll(async () => Sheets.bottomOf(card)).toBe(height);
  // A press beside it closes it, and opens nothing under it.
  await phone.touchscreen.tap(150, 90);
  await expect(card).toHaveCount(0);
  await expect(phone.locator(".panel")).toHaveCount(0);

  // Nor does a swipe beside it do anything to the task under the finger.
  const tasks = phone.locator("main .task");
  const count = await tasks.count();
  await display.tap();
  await expect(card).toBeVisible();
  await Finger.swipeAt(phone, [150, 90], 160);
  await expect(card).toHaveCount(0);
  await expect(phone.locator(".toast")).toHaveCount(0);
  // The browser takes a tap right after a swipe as the end of it, so the page starts afresh.
  await phone.reload();
  await expect(tasks).toHaveCount(count);

  // Back closes it and stays on the page; so does pulling it down, but not a little.
  await display.tap();
  await expect(card).toBeVisible();
  await phone.goBack();
  await expect(card).toHaveCount(0);
  await expect(phone).toHaveURL(/#\/inbox$/);
  await display.tap();
  await Finger.pullDown(phone, card, 40);
  await expect(card).toBeVisible();
  await Finger.pullDown(phone, card, 160);
  await expect(card).toHaveCount(0);
  await expect(phone).toHaveURL(/#\/inbox$/);

  // The panel for a new task stands on the bottom too, and what is typed in it is kept.
  await bar.getByRole("button", { name: "New Task" }).tap();
  const dialog = phone.getByRole("dialog", { name: "New Task" });
  await phone.keyboard.type("Hang the ropes");
  // It is above the bar, which stays.
  const { y: barTop } = await Sheets.boxOf(bar);
  await expect.poll(async () => Sheets.bottomOf(dialog)).toBe(barTop);
  await Finger.pullDown(phone, dialog, 160);
  await expect(dialog).toHaveCount(0);
  const notice = phone.getByRole("region", { name: "Unfinished Task" });
  await expect(notice).toContainText("Hang the ropes");
  await notice.getByRole("button", { name: "Discard" }).tap();
  await close();
});

test("UX-170 deleting anything but a task asks first, and says what else goes", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Cooperage");
  await Steps.capture(page, "Bend the staves @hoops");
  await Steps.capture(page, "Char the inside");
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.click();
  await page.getByRole("button", { name: "Delete project" }).click();
  const question = page.getByRole("dialog", { name: "Delete Cooperage?" });
  await expect(question).toContainText("This also deletes 2 tasks.");
  await question.getByRole("button", { name: "Cancel" }).click();
  // The menu it was chosen in goes with it, and its button has the focus.
  await expect(
    page.getByRole("button", { name: "Delete project" }),
  ).toHaveCount(0);
  await expect(more).toBeFocused();

  // The second press of a double click is no answer.
  await more.click();
  await page.getByRole("button", { name: "Delete project" }).dblclick();
  await expect(
    page.getByRole("heading", { level: 1, name: "Cooperage" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // A label says which tasks lose it; those stay.
  await page.goto("/#/manage/labels");
  const { row } = Doings.managed(page, "Labels");
  await row("@hoops").getByRole("link").focus();
  await page.keyboard.press("Delete");
  const asked = page.getByRole("dialog", { name: "Delete @hoops?" });
  await expect(asked).toContainText("This also changes 1 task.");
  await page.keyboard.press("Escape");
  await expect(row("@hoops").getByRole("link")).toBeFocused();
  await row("@hoops").getByRole("checkbox").check();
  const bulk = page.getByRole("group", { name: "Bulk Actions" });
  const all = bulk.getByRole("button", { name: "Delete" });
  await all.press("Enter");
  await page.keyboard.press("Escape");
  await expect(all).toBeFocused();
  await all.press("Enter");
  await page.keyboard.press("Enter");
  await expect(row("@hoops")).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Deleted @hoops");
});

/** Connects what is outside. */
class Integrations {
  /** Use a provider other than OpenAI, in the settings that are open. */
  static async useProvider(page: Page, address: string): Promise<Locator> {
    const section = page.getByRole("region", { name: "Semantic Search" });
    await section.getByText("Use Another Provider or Model").click();
    const form = section.getByRole("form", { name: "Provider and Models" });
    await form.getByLabel("Address").fill(address);
    await form
      .getByLabel("Key", { exact: false })
      .fill("sk-test-0123456789-wxyz");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved the provider and models")).toBeVisible();
    return section;
  }
}

test("UX-171 tasks can be spoken, and are checked before they are added", async ({
  page,
}) => {
  const provider = await FakeProvider.start();
  await page.context().grantPermissions(["microphone"]);
  await Accounts.signIn(page);
  await Steps.newProject(page, "Lantern Loft");
  // Without a key, it says what is missing and leads there.
  await Steps.blur(page);
  await page.keyboard.press("Shift+S");
  const panel = page.getByRole("dialog", { name: "Speak Tasks" });
  await panel.getByRole("button", { name: "Set Up" }).click();
  const section = page.getByRole("region", { name: "Semantic Search" });
  const start = section.getByRole("form", { name: "OpenAI Embeddings Key" });
  await expect(
    section.getByRole("link", { name: "API keys at OpenAI" }),
  ).toHaveAttribute("href", "https://platform.openai.com/api-keys");
  await start.getByRole("textbox").fill("sk-test-0123456789-wxyz");
  await start.getByRole("button", { name: "Save Key" }).click();
  await expect(section).toContainText("Your key ends in wxyz.");
  await Integrations.useProvider(page, provider.address);

  await page.getByRole("link", { name: "Lantern Loft" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Lantern Loft" }),
  ).toBeVisible();

  // One task goes to the panel for a new task, with what the page gives.
  provider.tasks = [
    { title: "Rinse the press", when: "tomorrow", subTasks: ["Find a hose"] },
  ];
  await page.keyboard.press("Shift+S");
  await expect(panel.getByRole("status")).toHaveText("Listening");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  await expect(dialog.getByRole("textbox", { name: "New Task" })).toHaveValue(
    "Rinse the press tomorrow #Lantern Loft",
  );
  await page.keyboard.press("Enter");
  await expect(
    page.locator("li.task", { hasText: "Rinse the press" }),
  ).toBeVisible();

  // Several are a list to check. Leaving it loses nothing.
  provider.tasks = [
    { title: "Buy yeast", priority: 1 },
    { title: "Wash the jars" },
  ];
  await page.keyboard.press("q");
  await dialog.getByRole("button", { name: "Speak Tasks" }).click();
  await panel.getByRole("button", { name: "Done" }).click();
  const list = panel.getByRole("textbox", { name: "List as Text" });
  await expect(list).toHaveValue("Buy yeast p1\nWash the jars");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await Steps.leftOver(page);
  await page.reload();
  const notice = page.getByRole("region", { name: "Unfinished Task" });
  await expect(notice).toContainText("Buy yeast");
  await notice.getByRole("button", { name: "Continue" }).click();
  await expect(list).toHaveValue("Buy yeast p1\nWash the jars");
  await panel.getByRole("button", { name: "Add 2 tasks" }).click();
  await expect(
    page.locator("li.task", { hasText: "Wash the jars" }),
  ).toBeVisible();

  // What was recorded can be sent again when the provider could not be reached.
  provider.isDown = true;
  await Steps.blur(page);
  await page.keyboard.press("Shift+S");
  await panel.getByRole("button", { name: "Done" }).click();
  await expect(panel.getByRole("alert")).toBeVisible();
  provider.isDown = false;
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.keyboard.press("Shift+S");
  await panel.getByRole("button", { name: "Try Again" }).click();
  await expect(list).toBeVisible();
  await panel.getByRole("button", { name: "Cancel" }).click();

  // So can one that was left, and it is not sent before.
  await Steps.blur(page);
  await page.keyboard.press("Shift+S");
  await expect(panel.getByRole("timer")).toHaveText("0:01");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Your recording is kept.")).toBeVisible();
  await page.keyboard.press("Shift+S");
  await expect(panel.getByRole("button", { name: "Send" })).toBeVisible();
  await panel.getByRole("button", { name: "Discard" }).click();
  await expect(panel).toHaveCount(0);
  await provider.stop();
});

test("UX-172 the search finds tasks by what they mean, once that is turned on", async ({
  page,
}) => {
  const provider = await FakeProvider.start();
  provider.alike = [["tires", "vehicle"]];
  await Accounts.signIn(page);
  await Steps.capture(page, "Rotate the tires");
  await Steps.openSettings(page, "Integrations");
  // Naming the provider and giving its key is all it takes.
  const section = await Integrations.useProvider(page, provider.address);
  await expect(section.getByLabel("Semantic Search")).toBeChecked();
  await section.getByRole("button", { name: "Test" }).click();
  await expect(page.getByText("It works: the provider answered")).toBeVisible();
  // No task is sent to try it.
  expect(provider.read).toStrictEqual(["test"]);

  // What another device changed shows, also when it arrives after a test that began before it.
  const tested = Promise.withResolvers<undefined>();
  await page.route("**/api/assist/test", async (route) => {
    await tested.promise;
    await route.continue();
  });
  const changed = Promise.withResolvers<undefined>();
  await page.route("**/api/assist", async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    await changed.promise;
    await route.fulfill({
      response,
      body: body.replace(/"meaningModel":"[^"]*"/, '"meaningModel":"newer"'),
    });
  });
  const answered = page.waitForResponse("**/api/assist/test");
  await section.getByRole("button", { name: "Test" }).click();
  const read = page.waitForRequest("**/api/assist");
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await read;
  tested.resolve(undefined);
  await answered;
  await expect(section.getByRole("button", { name: "Test" })).toBeFocused();
  changed.resolve(undefined);
  await expect(section.getByLabel("Embeddings Model")).toHaveValue("newer");
  await page.unrouteAll({ behavior: "wait" });

  await Steps.blur(page);
  await page.keyboard.press("/");
  await page.keyboard.type("vehicle");
  const similar = page.getByRole("region", { name: "Similar Tasks" });
  await expect(similar.getByRole("button")).toHaveText(/Rotate the tires/);
  await similar.getByRole("button").click();
  await expect(page.locator(".panel")).toContainText("Rotate the tires");

  // The key can be removed, and nothing is sent any more.
  await Steps.openSettings(page, "Integrations");
  await section.getByRole("button", { name: "Remove Key" }).click();
  await Steps.confirm(page, "Remove", "Key");
  await expect(section.getByRole("button", { name: "Save Key" })).toBeVisible();
  await provider.stop();
});

test("UX-180 a shortcut and sharing open quick add over the page", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.goto("/?quick-add");
  const panel = page.getByRole("dialog", { name: "New Task" });
  await expect(panel.getByRole("textbox", { name: "New Task" })).toBeFocused();
  // The address asks once: opening the page again shows the page.
  await expect(page).not.toHaveURL(/quick-add/);

  const shared = new URLSearchParams({
    "shared-title": "Read about sundials",
    "shared-text": "https://sundials.example/",
  });
  await page.goto(`/?${shared.toString()}`);
  await expect(panel.getByRole("textbox", { name: "New Task" })).toHaveValue(
    "Read about sundials",
  );
  await expect(panel.getByRole("textbox", { name: "Description" })).toHaveValue(
    "https://sundials.example/",
  );
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("main")).toBeVisible();
});

test("UX-181 the phone app's small window is quick add alone, and says when it can go", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.addInitScript(() => {
    const heard: string[] = [];
    Object.assign(window, {
      heard,
      waymarkApp: {
        postMessage: (text: string) => heard.push(text),
        onmessage: null,
      },
    });
  });
  const heard = async (): Promise<readonly string[]> =>
    page.evaluate(() =>
      [Reflect.get(window, "heard")].flat().map((said) => String(said)),
    );
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/?quick-add=alone");
  const line = page.getByRole("textbox", { name: "New Task" });
  await expect(line).toBeFocused();
  await expect(page.getByRole("main")).toHaveCount(0);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await line.fill("Wind the sundial tomorrow p1");
  await page.getByRole("button", { name: "Add Task" }).click();
  await expect(line).toHaveCount(0);
  const steps = async (): Promise<readonly string[]> =>
    (await heard()).filter((said) => /^\w+$/.test(said));
  await expect.poll(steps).toEqual(["ready", "added", "closed", "sent"]);
  // Nothing of the page covers what is behind the window.
  expect(await heard()).toContain('{"background":"rgba(0, 0, 0, 0)"}');

  await page.goto("/#/inbox");
  await expect(
    page.locator("li.task").filter({ hasText: "Wind the sundial" }),
  ).toBeVisible();
  // Its notifications are the app's own.
  const settings = await Steps.openSettings(page, "Notifications");
  await settings.getByRole("button", { name: "App settings" }).click();
  await expect.poll(heard).toContain("settings");
});

/** Pastes files, as a screenshot is pasted. */
class Pasting {
  /** Paste a picture where the focus is, or on the page. */
  static async picture(
    page: Page,
    name: string,
    text = "",
    inPage = "",
  ): Promise<void> {
    await page.evaluate(
      ([fileName = "", beside = "", html = ""]) => {
        const canvas = document.createElement("canvas");
        canvas.width = 300;
        canvas.height = 100;
        const bytes = atob(canvas.toDataURL("image/png").split(",")[1] ?? "");
        const clipboardData = new DataTransfer();
        clipboardData.items.add(
          new File(
            [Uint8Array.from(bytes, (letter) => letter.charCodeAt(0))],
            fileName,
            { type: "image/png" },
          ),
        );
        if (beside !== "") {
          clipboardData.setData("text/plain", beside);
          clipboardData.setData("text/html", html);
        }
        (document.activeElement ?? document.body).dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      [name, text, inPage],
    );
  }
}

test("UX-183 a press on a task edits its title, and a button opens it", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Sail Loft");
  await Steps.capture(page, "Mend the sail");
  const row = page.locator(".view li.task", { hasText: "Mend the sail" });
  const details = page.getByRole("complementary", { name: "Task Details" });
  const words = await row.locator(".task-title").boundingBox();
  await page.mouse.click((words?.x ?? 0) + 1, (words?.y ?? 0) + 10);
  const title = page.getByRole("textbox", { name: "Title of Mend the sail" });
  await expect(title).toBeFocused();
  // The cursor is where the press was, and not at the end.
  await page.keyboard.type("Now: ");
  await page.keyboard.press("Enter");
  await expect(row.locator(".task-title")).toHaveText(/^Now: Mend the sail$/);
  await expect(details).toHaveCount(0);
  await row.hover();
  await row.getByRole("button", { name: "Open Now: Mend the sail" }).click();
  await expect(details).toBeVisible();
  // One Escape closes it.
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(row).toHaveClass(/selected/);
  // Enter is for the title again, and not for the button that was pressed.
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("textbox", { name: "Title of Now: Mend the sail" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await Steps.synced(page);

  // A tap opens it, as typing on a phone covers half the list.
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto(page.url());
  await phone.locator(".view li.task .task-body").tap();
  await expect(
    phone.getByRole("complementary", { name: "Task Details" }),
  ).toBeVisible();
  await close();
});

test("UX-184 after a task is done, the keys go on from the one closest to it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Hemp Yard");
  await Doings.fillList(
    page,
    "Lay the rope\n  Comb the hemp\n  Spin the yarn\n  Tar the yarn\nSweep the walk\n## Shed\nFix the door\nOil the lock",
  );
  const row = (title: string): Locator =>
    page.locator(".view li.task", { hasText: title });
  const done = async (title: string, next: string): Promise<void> => {
    await Steps.light(row(title));
    await page.keyboard.press("e");
    await expect(row(title)).toHaveCount(0);
    await expect(row(next)).toHaveClass(/selected/);
  };
  // The last sub-task goes on to another of the same task, and the last of all to that task.
  await done("Tar the yarn", "Spin the yarn");
  await done("Comb the hemp", "Spin the yarn");
  await done("Spin the yarn", "Lay the rope");
  // The last of a section goes on in that section.
  await done("Oil the lock", "Fix the door");
  // So it does when one is deleted in its menu.
  await Steps.light(row("Sweep the walk"));
  await row("Sweep the walk").click({ button: "right" });
  await page
    .locator(".context-menu")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(row("Lay the rope")).toHaveClass(/selected/);
  await page.keyboard.press("Control+z");
  await expect(row("Sweep the walk")).toBeVisible();
  await done("Sweep the walk", "Lay the rope");
});

test("UX-185 Shift Enter adds a task and opens it", async ({ page }) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Chart Room");
  await page.keyboard.press("q");
  await page.keyboard.type("Roll the maps tomorrow");
  await page.keyboard.press("Shift+Enter");
  await expect(page.getByRole("dialog", { name: "New Task" })).toHaveCount(0);
  const details = page.getByRole("complementary", { name: "Task Details" });
  await expect(details.getByRole("textbox", { name: "Title" })).toHaveValue(
    "Roll the maps",
  );
  await expect(details.getByRole("button", { name: /^Date:/ })).toContainText(
    "Tomorrow",
  );

  // So it does with a sub-task, and nothing of it is left in the line.
  await details.getByRole("button", { name: "Add a sub-task" }).click();
  await page.keyboard.type("Find the string");
  await page.keyboard.press("Shift+Enter");
  await expect(details.getByRole("textbox", { name: "Title" })).toHaveValue(
    "Find the string",
  );
  await page.keyboard.press("Escape");
  await Steps.open(
    page.locator(".view li.task", { hasText: "Roll the maps" }).first(),
  );
  await expect(details.locator("li.task")).toHaveCount(1);
  await expect(
    details.getByRole("textbox", { name: "New Sub-Task" }),
  ).toHaveCount(0);
});

test("UX-186 a pasted picture is attached to the task that is typed or highlighted, and opens in the page", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Dark Room");
  await page.keyboard.press("q");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  await page.keyboard.type("Hang the prints");
  await Pasting.picture(page, "first.png");
  await expect(dialog).toContainText("first.png");
  await page.keyboard.press("Enter");
  const row = page.locator(".view li.task", { hasText: "Hang the prints" });
  await expect(row).toContainText("1 Comment");
  await Steps.light(row);
  await Pasting.picture(page, "second.png");
  await expect(row).toContainText("2 Comments");

  await Steps.open(row);
  const comments = page
    .getByRole("complementary", { name: "Task Details" })
    .getByRole("region", { name: "Comments" });
  await expect(comments.locator(".comment-author").first()).toHaveText(
    Accounts.owner.name,
  );
  // The small picture has the shape of the large one.
  const small = comments.getByRole("img", { name: "first.png" });
  await expect
    .poll(async () => {
      const box = await small.boundingBox();
      return box === null ? 0 : Math.round((box.width / box.height) * 10) / 10;
    })
    .toBe(3);
  await small.click();
  const viewer = page.getByRole("dialog", { name: "first.png" });
  await expect(viewer.getByRole("img")).toBeVisible();
  expect(page.context().pages()).toHaveLength(1);
  // Nothing under it takes a key or a paste.
  await Pasting.picture(page, "third.png");
  await page.keyboard.press("e");
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press("Tab");
    await expect(page.locator("#root :focus")).toHaveCount(0);
  }
  await viewer.focus();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await expect(comments).toBeVisible();
  await expect(row).toContainText("2 Comments");

  // In the list as text there is no task that a picture could mean.
  await page.keyboard.press("Escape");
  await Steps.light(row);
  await Steps.pressMore(page, "Edit as text");
  await page.getByRole("textbox", { name: "List as Text" }).focus();
  await Pasting.picture(page, "fourth.png");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(row).toContainText("2 Comments");
});

test("UX-186 a file that arrives after its line is closed is with the unfinished task", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Mail Boat");
  let arrive = (): void => undefined;
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  await page.route("**/api/files**", async (route) => {
    await arrived;
    await route.continue();
  });
  await page.keyboard.press("q");
  await page.keyboard.type("Sort the post");
  await Pasting.picture(page, "stamp.png");
  await page.keyboard.press("Escape");
  const notice = page.getByRole("region", { name: "Unfinished Task" });
  await expect(notice).toContainText("Sort the post");
  arrive();
  await expect(
    page.getByText("Attached stamp.png to the unfinished task"),
  ).toBeVisible();
  await notice.getByRole("button", { name: "Continue" }).click();
  const dialog = page.getByRole("dialog", { name: "New Task" });
  await expect(dialog).toContainText("stamp.png");
  await dialog.getByRole("button", { name: "Add Task" }).click();
  await expect(page.locator(".view li.task")).toContainText("1 Comment");
});

test("UX-187 a title wraps the same whether its task is highlighted or not", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Long Room");
  await Steps.capture(page, `Count ${"every single oar ".repeat(9)}twice`);
  await Steps.blur(page);
  const row = page.locator(".view li.task");
  const title = row.locator(".task-title");
  const before = await title.boundingBox();
  await page.keyboard.press("ArrowDown");
  await expect(row).toHaveClass(/selected/);
  expect(await title.boundingBox()).toStrictEqual(before);
  await row.hover();
  expect(await title.boundingBox()).toStrictEqual(before);
});

test("UX-188 a task that repeats has an open checkbox again at its next date", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Clock Tower");
  await Steps.capture(page, "Wind the tower clock every day");
  const box = page.locator(".view li.task").getByRole("checkbox");
  await box.click();
  await expect(page.locator(".view li.task")).toContainText("Tomorrow");
  await expect(box).not.toBeChecked();
  // The pointer is still on it, and there is no mark in it that looks like done.
  await expect(box.locator("svg")).toHaveCSS("opacity", "0");
});

test("UX-189 on a phone, projects and filters are a tap away, and the bar stays while a task is added", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Ferry Steps");
  // What is folded away in the sidebar is there on the phone's sheet all the same.
  const fold = page
    .getByRole("navigation", { name: "Projects" })
    .getByRole("button", { name: "Projects", exact: true });
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await Steps.synced(page);
  const { phone, close } = await Doings.openPhone(browser);
  const bar = phone.getByRole("navigation", { name: "Quick Access" });
  const sheet = phone.getByRole("group", { name: "Projects and Filters" });
  await bar.getByRole("button", { name: "Projects" }).tap();
  await sheet
    .getByRole("navigation", { name: "Projects" })
    .getByRole("link", { name: "Ferry Steps" })
    .tap();
  const heading = phone.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Ferry Steps");
  await expect(sheet).toHaveCount(0);

  // In the menu, the page that is shown already closes it as well.
  await bar.getByRole("button", { name: "Menu" }).tap();
  const projects = phone.getByRole("navigation", { name: "Projects" });
  await projects.getByRole("button", { name: "Projects", exact: true }).tap();
  const link = projects.getByRole("link", { name: "Ferry Steps" });
  await link.tap();
  await expect(link).not.toBeInViewport();
  await expect(heading).toHaveText("Ferry Steps");

  await bar.getByRole("button", { name: "New Task" }).tap();
  await phone.keyboard.type("Salt the steps");
  await expect(bar).toBeInViewport({ ratio: 1 });
  await phone.keyboard.press("Enter");
  await expect(phone.locator(".view li.task")).toContainText("Salt the steps");

  // The Enter key of the phone's keyboard adds a project.
  await phone.goto("/#/manage/projects");
  await phone.getByRole("button", { name: "New Project" }).first().tap();
  const name = phone.getByRole("textbox", { name: "New Project" });
  await expect(name).toHaveAttribute("enterkeyhint", "done");
  await name.fill("Slip Rails");
  await name.press("Enter");
  await expect(
    phone.getByRole("link", { name: "Slip Rails" }).first(),
  ).toBeVisible();
  await close();
});

test("UX-190 a token needs no name, is copied with one press, and can get a new secret", async ({
  page,
  request,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await Accounts.signIn(page);
  await Steps.openSettings(page, "Integrations");
  const form = page.getByRole("form", { name: "New Token" });
  await form.getByRole("button", { name: "Create Token" }).click();
  const secret = page.getByRole("textbox", { name: "New Token" });
  await expect(secret).toHaveValue(/^waymark_/);
  const old = await secret.inputValue();
  await page.getByRole("button", { name: "Copy New Token" }).click();
  expect(await page.evaluate(async () => navigator.clipboard.readText())).toBe(
    old,
  );
  const row = page
    .getByRole("table", { name: "Tokens" })
    .getByRole("row", { name: /^Token \d+/ });
  const rotate = row.getByRole("button", { name: /^Rotate Token/ });
  await rotate.click();
  await Steps.confirm(page, "Rotate");
  await expect(secret).not.toHaveValue(old);
  const answer = async (token: string): Promise<number> =>
    (
      await request.get("/api/v1/user", {
        headers: { authorization: `Bearer ${token}` },
      })
    ).status();
  expect(await answer(old)).toBe(401);
  expect(await answer(await secret.inputValue())).toBe(200);
  await expect(row).toHaveCount(1);
  const revoke = row.getByRole("button", { name: /^Revoke Token/ });
  await revoke.click();
  await Steps.confirm(page, "Revoke");
  await expect(row).toHaveCount(0);
});

test("UX-185 the keys go on in a task that was added and opened from a line, and one Escape closes it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Splicing Bench");
  const line = page.getByRole("textbox", { name: "Add Task" });
  await line.fill("Splice the long rope");
  await line.press("Shift+Enter");
  const details = page.getByRole("complementary", { name: "Task Details" });
  await expect(details.getByRole("textbox", { name: "Title" })).toHaveValue(
    "Splice the long rope",
  );
  await expect(details.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(line).toHaveValue("");
});

test("UX-186 a picture that comes with text is attached, except where the text is typed", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Slide Box");
  await Steps.capture(page, "Sort the slides");
  await Steps.blur(page);
  const row = page.locator(".view li.task", { hasText: "Sort the slides" });
  await Steps.light(row);
  await Pasting.picture(page, "cells.png", "1\t2");
  await expect(row).toContainText("1 Comment");

  // A table that is copied has a picture of itself, and a picture from a page its address.
  await page.keyboard.press("q");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  await page.keyboard.type("Label the box");
  await Pasting.picture(page, "table.png", "1\t2");
  const address = "https://example.com/web.png?w=3&h=1";
  const other = '<img src="https://example.com/b.png">';
  await Pasting.picture(page, "other.png", address);
  await Pasting.picture(page, "other.png", address, other);
  const lazy = `<img data-src="${address}" src="https://example.com/b.png">`;
  await Pasting.picture(page, "other.png", address, lazy);
  await Pasting.picture(
    page,
    "web.png",
    address,
    `<img src="${address.replaceAll("&", "&amp;")}">`,
  );
  await expect(dialog).toContainText("web.png");
  await expect(dialog).not.toContainText("table.png");
  await expect(dialog).not.toContainText("other.png");
  // Also while one of the fields has the focus.
  await dialog.getByRole("button", { name: "Add Sub-Task" }).focus();
  await Pasting.picture(page, "field.png");
  await expect(dialog).toContainText("field.png");
  await page.keyboard.press("Escape");
  await Steps.leftOver(page);
  await page
    .getByRole("region", { name: "Unfinished Task" })
    .getByRole("button", { name: /Discard/ })
    .click();
});

test("UX-189 on a phone, the bar works while a task is typed, and its sheet goes once a filter is saved", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { phone, close } = await Doings.openPhone(browser);
  const bar = phone.getByRole("navigation", { name: "Quick Access" });
  await bar.getByRole("button", { name: "New Task" }).tap();
  const dialog = phone.getByRole("dialog", { name: "New Task" });
  await phone.keyboard.type("Coil the hawser");
  // Until the panel has slid in, it is over the bar.
  await dialog.click({ trial: true });
  // The page under the panel takes no presses itself, so it is the place on the screen that counts.
  const today = await bar.getByRole("link", { name: "Today" }).boundingBox();
  assert.ok(today !== null);
  await phone.touchscreen.tap(today.x + 20, today.y + 20);
  await expect(dialog).toHaveCount(0);
  await expect(phone).toHaveURL(/#\/today$/);
  const left = phone.getByRole("region", { name: "Unfinished Task" });
  await expect(left).toContainText("Coil the hawser");
  await left.getByRole("button", { name: /Discard/ }).tap();

  const sheet = phone.getByRole("group", { name: "Projects and Filters" });
  await bar.getByRole("button", { name: "Projects" }).tap();
  await sheet.getByRole("button", { name: "New Filter" }).tap();
  await sheet.getByRole("textbox", { name: "Filter Name" }).fill("Hawsers");
  await sheet.getByRole("textbox", { name: "Query" }).fill("today");
  await sheet.getByRole("button", { name: "Save" }).tap();
  await expect(phone.getByRole("heading", { level: 1 })).toHaveText("Hawsers");
  await expect(sheet).toHaveCount(0);

  // With the keyboard put away, a button adds the project, and a name left half typed is still there.
  await phone.goto("/#/manage/projects");
  const start = phone.getByRole("button", { name: "New Project" }).first();
  await start.tap();
  const name = phone.getByRole("textbox", { name: "New Project" });
  await name.fill("Bollard Row");
  await name.blur();
  await start.tap();
  await expect(name).toHaveValue("Bollard Row");
  await phone.getByRole("button", { name: "Add", exact: true }).tap();
  await expect(
    phone.getByRole("link", { name: "Bollard Row" }).first(),
  ).toBeVisible();
  await close();
});

test("UX-190 a new secret stays until it is copied, whatever is done to other tokens", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.openSettings(page, "Integrations");
  const form = page.getByRole("form", { name: "New Token" });
  const secret = page.getByRole("textbox", { name: "New Token" });
  const create = async (name: string): Promise<void> => {
    await form.getByLabel("Name").fill(name);
    await form.getByRole("button", { name: "Create Token" }).click();
  };
  const table = page.getByRole("table", { name: "Tokens" });
  await create("Lighthouse");
  await expect(table).toContainText("Lighthouse");
  await create("Foghorn");
  await expect(table).toContainText("Foghorn");
  const shown = await secret.inputValue();
  // Two of one name could not be told apart.
  await create("Foghorn");
  await expect(
    page.getByRole("alert").filter({ hasText: "has this name" }),
  ).toBeVisible();

  // Each is one line of the table.
  const row = table.getByRole("row", { name: /^Lighthouse/ });
  expect((await row.boundingBox())?.height).toBeLessThan(56);
  for (const name of ["Lighthouse", "Foghorn"]) {
    const revoke = table.getByRole("button", { name: `Revoke ${name}` });
    await revoke.click();
    await Steps.confirm(page, "Revoke", name);
    await expect(table.getByText(name, { exact: true })).toHaveCount(0);
    if (name === "Lighthouse") {
      await expect(secret).toHaveValue(shown);
    }
  }
  await expect(secret).toHaveCount(0);
});

test("UX-190 a late or failed answer takes nothing new from the lists and fields of Integrations", async ({
  page,
}) => {
  await Accounts.signIn(page);
  const look = async (): Promise<void> =>
    page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
    });

  // The settings that were asked for first come last, and differ.
  const first = Promise.withResolvers<undefined>();
  let asked = 0;
  await page.route("**/api/assist", async (route) => {
    asked += 1;
    if (route.request().method() !== "GET" || asked > 1) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    await first.promise;
    const body = await response.text();
    await route.fulfill({
      response,
      body: body.replace(/"meaningModel":"[^"]*"/, '"meaningModel":"late"'),
    });
  });
  await Steps.openSettings(page, "Integrations");
  await expect.poll(() => asked).toBe(1);
  await look();
  await page.getByText("Use Another Provider or Model").click();
  const model = page
    .getByRole("form", { name: "Provider and Models" })
    .getByLabel("Embeddings Model");
  await model.fill("typed-model");
  const late = page.waitForResponse("**/api/assist");
  first.resolve(undefined);
  await late;
  await expect(model).toHaveValue("typed-model");

  // The list after a token is made comes late, and one that was asked for after it fails.
  const list = Promise.withResolvers<undefined>();
  const gone = Promise.withResolvers<undefined>();
  let reads = 0;
  await page.route("**/api/tokens", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    reads += 1;
    if (reads === 1) {
      await list.promise;
      await route.continue();
    } else {
      await route.abort();
      gone.resolve(undefined);
    }
  });
  const form = page.getByRole("form", { name: "New Token" });
  await form.getByLabel("Name").fill("Breakwater");
  await form.getByRole("button", { name: "Create Token" }).click();
  await expect.poll(() => reads).toBe(1);
  await look();
  await gone.promise;
  list.resolve(undefined);
  await expect(page.getByRole("table", { name: "Tokens" })).toContainText(
    "Breakwater",
  );
  await page.unrouteAll({ behavior: "wait" });
});

test("UX-155 the card of a field leaves the title of its task in sight", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await page.setViewportSize({ width: 1366, height: 560 });
  await Steps.newProject(page, "Ladder Rack");
  for (const title of ["Top rung", "Middle rung", "Lower rung", "Foot rung"]) {
    await Steps.capture(page, title);
  }
  await Steps.blur(page);
  const look = async (title: string): Promise<void> => {
    const row = page.locator(".view li.task", { hasText: title });
    await Steps.light(row);
    await page.keyboard.press("d");
    const card = page.getByRole("dialog", { name: `Change ${title}` });
    await expect(card.getByRole("button", { name: "Tomorrow" })).toBeVisible();
    const words = await row.locator(".task-title").boundingBox();
    const over = await card.boundingBox();
    assert.ok(words !== null && over !== null);
    const isApart =
      over.x >= words.x + 80 ||
      over.x + over.width <= words.x ||
      over.y >= words.y + words.height ||
      over.y + over.height <= words.y;
    expect(isApart, title).toBe(true);
    expect(over.y).toBeGreaterThanOrEqual(0);
    expect(over.y + over.height).toBeLessThanOrEqual(560);
    await page.keyboard.press("Escape");
  };
  for (const title of ["Top rung", "Middle rung", "Lower rung", "Foot rung"]) {
    await look(title);
  }
  // The column of a board is narrower than the card.
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByLabel("Layout").selectOption({ label: "Board" });
  await page.keyboard.press("Escape");
  for (const title of ["Top rung", "Lower rung", "Foot rung"]) {
    await look(title);
  }
});

test("UX-183 a press on a calendar edits the title in the details", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Almanac");
  await Steps.capture(page, "Chart the eclipse today 11am");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByLabel("Layout").selectOption({ label: "Calendar Week" });
  await page.keyboard.press("Escape");
  await page
    .locator(".cal-task", { hasText: "Chart the eclipse" })
    .locator(".cal-task-body")
    .click();
  await expect(
    page
      .getByRole("complementary", { name: "Task Details" })
      .getByRole("textbox", { name: "Title" }),
  ).toBeFocused();
});

test("UX-61 the pointer chooses nothing in the search or among what is late", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Late Shelf");
  await Steps.capture(page, "Oldest book yesterday");
  await Steps.capture(page, "Second book yesterday");
  await page.keyboard.press("Control+k");
  const found = page.locator(".palette li button");
  await expect(found.nth(3)).toBeVisible();
  await found.nth(2).hover();
  await found.nth(3).hover();
  await expect(found.first()).toHaveClass(/active/);
  await page.keyboard.press("Escape");

  await page.goto("/#/today");
  await page.getByRole("button", { name: "Reschedule One by One" }).click();
  const review = page.locator(".review");
  await expect(review.getByRole("button", { name: "Tomorrow" })).toBeVisible();
  const row = page.locator(".view li.task", { hasText: "Second book" });
  await Steps.light(row);
  await review.hover();
  await review.getByRole("button", { name: "Tomorrow" }).hover();
  await expect(row).toHaveClass(/selected/);
});

test("UX-199 what is hard to undo is asked in a dialog, which leaves the page and the focus as they were", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.openSettings(page, "Integrations");
  const form = page.getByRole("form", { name: "New Token" });
  await form.getByLabel("Name").fill("Lock keeper");
  await form.getByRole("button", { name: "Create Token" }).click();
  const row = page
    .getByRole("table", { name: "Tokens" })
    .getByRole("row", { name: /^Lock keeper/ });
  const revoke = row.getByRole("button", { name: "Revoke Lock keeper" });
  await expect(revoke).toHaveAttribute("title", "Revoke");
  await revoke.focus();
  const before = await row.boundingBox();
  await page.keyboard.press("Enter");
  const question = page.getByRole("dialog", { name: "Revoke Lock keeper?" });
  const yes = question.getByRole("button", { name: "Revoke" });
  await expect(yes).toBeFocused();
  await expect(question).toContainText("can no longer reach your account");
  expect(await row.boundingBox()).toStrictEqual(before);
  // The focus stays in it, and no key reaches the page.
  await page.keyboard.press("Shift+Tab");
  await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("?");
  await expect(
    page.getByRole("dialog", { name: "Keyboard Shortcuts" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(revoke).toBeFocused();
  // So does a press beside it.
  await revoke.click();
  await page.mouse.click(5, 5);
  await expect(question).toHaveCount(0);
  await expect(row).toBeVisible();

  // On a phone it fits, and Back is a no.
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/settings/integrations");
  const there = phone.getByRole("button", { name: "Revoke Lock keeper" });
  await there.tap();
  const asked = phone.getByRole("dialog", { name: "Revoke Lock keeper?" });
  await expect(asked).toBeInViewport({ ratio: 1 });
  await phone.goBack();
  await expect(asked).toHaveCount(0);
  await expect(phone).toHaveURL(/settings\/integrations$/);
  await there.tap();
  await asked.getByRole("button", { name: "Revoke" }).tap();
  await expect(there).toHaveCount(0);
  await close();
});

test("UX-200 a token is given any of several scopes, and does no more than they allow", async ({
  page,
  request,
}) => {
  await Accounts.signIn(page);
  await Steps.openSettings(page, "Integrations");
  const form = page.getByRole("form", { name: "New Token" });
  const scopes = form.getByRole("group", { name: "Scopes" });
  await expect(scopes.getByRole("checkbox")).toHaveCount(5);
  // What only reads is chosen already; one is needed at least.
  await expect(scopes.getByRole("checkbox", { checked: true })).toHaveCount(2);
  const make = form.getByRole("button", { name: "Create Token" });
  await scopes.getByLabel("Read tasks").uncheck();
  await scopes.getByLabel("Read projects").uncheck();
  await expect(make).toBeDisabled();
  await scopes.getByLabel("Add and change tasks").check();
  await form.getByLabel("Name").fill("Mooring bell");
  await make.click();
  const secret = page.getByRole("textbox", { name: "New Token" });
  await expect(secret).toHaveValue(/^waymark_/);
  const headers = { authorization: `Bearer ${await secret.inputValue()}` };
  const data = { title: "Grease the mooring bell" };
  const added = await request.post("/api/v1/tasks", { headers, data });
  expect(added.status()).toBe(202);
  const refused = await request.get("/api/v1/tasks", { headers });
  expect(refused.status()).toBe(403);
  expect(await refused.text()).toContain("tasks:read");
  await page.getByRole("button", { name: "Revoke Mooring bell" }).click();
  await Steps.confirm(page, "Revoke", "Mooring bell");
});

test("UX-201 every session can be seen, and ended together with all the others", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  const { context, guest } = await Accounts.invite(page, browser, "Sandpiper");
  const { phone } = await Doings.openPhone(browser, {
    name: "Sandpiper",
    password: Accounts.guestPassword,
  });
  await expect(phone.getByRole("main")).toBeVisible();
  const security = await Steps.openSettings(guest, "Security");
  const rows = security
    .getByRole("table", { name: "Sessions" })
    .locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await security
    .getByRole("button", { name: "Sign Out Everywhere Else" })
    .click();
  await Steps.confirm(guest, "Sign Out", "Everywhere Else");
  await expect(rows).toHaveCount(1);
  const again = await Doings.openPhone(browser, {
    name: "Sandpiper",
    password: Accounts.guestPassword,
  });
  await expect(again.phone.getByRole("main")).toBeVisible();
  await security
    .getByRole("button", { name: "Sign Out Everywhere", exact: true })
    .click();
  await Steps.confirm(guest, "Sign Out", "Everywhere");
  await expect(guest.getByRole("button", { name: "Sign In" })).toBeVisible();
  await again.phone.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    again.phone.getByRole("button", { name: "Sign In" }),
  ).toBeVisible();
  await again.phone.context().close();
  await phone.context().close();
  await context.close();
});

test("UX-202 Help has its contents beside it, in groups, and on a phone before it", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await page.goto("/#/help");
  const help = page.getByRole("main", { name: "Help" });
  const contents = help.getByRole("navigation", { name: "Contents" });
  for (const group of ["Tasks", "Lists", "Account", "Reference"]) {
    await expect(contents.getByRole("group", { name: group })).toBeVisible();
  }
  await contents.getByRole("link", { name: "Keyboard Shortcuts" }).click();
  await expect(
    help
      .getByRole("region", { name: "Keyboard Shortcuts" })
      .getByRole("heading")
      .first(),
  ).toBeInViewport();
  await expect(
    contents.getByRole("link", { name: "Typing a Task" }),
  ).toBeInViewport();
  // With less room they are over the text, which then has all of it, and can be folded away.
  await expect(contents.getByRole("button")).toBeHidden();
  await page.setViewportSize({ width: 957, height: 760 });
  const fold = contents.getByRole("button", { name: "Contents" });
  await fold.click();
  await expect(
    contents.getByRole("link", { name: "Typing a Task" }),
  ).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(
    contents.getByRole("link", { name: "Typing a Task" }),
  ).toBeVisible();

  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto("/#/help");
  const links = phone.getByRole("navigation", { name: "Contents" });
  await expect(
    links.getByRole("link", { name: "Typing a Task" }),
  ).toBeInViewport();
  const width = await phone.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect(width).toBeLessThanOrEqual(375);
  await close();
});

test("UX-203 marks in a title are drawn, and show their signs while it is typed", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Chandlery");
  const typed = "Order **ten** ++new++ `p1 shackles` today";
  await Steps.capture(page, typed);
  const row = page.locator(".view li.task", { hasText: "shackles" });
  const title = row.locator(".task-title");
  await expect(title).toHaveText("Order ten new p1 shackles");
  await expect(title.locator("strong")).toHaveText("ten");
  await expect(title.locator("u")).toHaveText("new");
  await expect(title.locator("code")).toHaveText("p1 shackles");
  await expect(row).toHaveClass(/prio-4/);
  await expect(
    row.getByRole("checkbox", { name: "Complete Order ten new p1 shackles" }),
  ).toBeVisible();

  // A press in a word puts the caret there, signs counted.
  await title.locator("strong").click({ position: { x: 1, y: 6 } });
  const field = page.getByRole("textbox", { name: /^Title of/ });
  await expect(field).toBeFocused();
  await page.keyboard.type("x");
  await expect(field).toHaveValue(/Order \*\*xten\*\*/);
  await page.keyboard.press("Escape");

  await Steps.open(row);
  const panel = page.getByRole("complementary", { name: "Task Details" });
  await expect(panel.locator(".title-box strong")).toHaveText("ten");
  const edited = panel.getByRole("textbox", { name: "Title" });
  await edited.focus();
  await expect(panel.locator(".title-box strong")).toBeHidden();
  await expect(edited).toHaveValue("Order **ten** ++new++ `p1 shackles`");
});

test("UX-204 everything that changes selected tasks is under Edit, and the keys go straight to it", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Keelson");
  await Steps.capture(page, "Oil the pawls");
  await Steps.capture(page, "Count the bars");
  for (const name of ["Oil the pawls", "Count the bars"]) {
    await page
      .locator(".view li.task", { hasText: name })
      .locator(".task-body")
      .click({ modifiers: ["Shift"] });
  }
  const bar = page.getByRole("toolbar", { name: "Bulk Actions" });
  await expect(bar.locator(".bulk-actions button")).toHaveText([
    "Complete",
    "Edit",
    "Delete",
  ]);

  // The narrowest phone still shows all of it.
  await page.setViewportSize({ width: 320, height: 640 });
  for (const name of ["Complete", "Edit", "Delete", "Clear Selection"]) {
    await expect(bar.getByRole("button", { name })).toBeInViewport({
      ratio: 1,
    });
  }
  await page.setViewportSize({ width: 1280, height: 800 });

  await bar.getByRole("button", { name: "Edit" }).click();
  await bar.getByRole("button", { name: "Priority…" }).click();
  await bar.getByRole("button", { name: "Priority: Back to Edit" }).click();
  await expect(bar.getByRole("button", { name: "Priority…" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bar.locator(".menu-card")).toHaveCount(0);

  await page.keyboard.press("l");
  await expect(
    bar.getByRole("button", { name: "Add a Label: Back to Edit" }),
  ).toBeVisible();
  await expect(bar.locator(".menu-card input")).toBeFocused();
  await page.keyboard.type("keelson");
  await page.keyboard.press("Enter");
  await expect(
    page.locator(".view li.task .label", { hasText: "keelson" }),
  ).toHaveCount(2);
});

test("UX-204 the key for an earlier day waits for a menu that is still loading", async ({
  page,
}) => {
  const arrival = Promise.withResolvers<null>();
  await page.route("**/PanelItems*.js", async (route) => {
    await arrival.promise;
    await route.continue();
  });
  await Accounts.signIn(page);
  await Steps.newProject(page, "Garboard");
  await Steps.capture(page, "Grease the drum");
  // Opened by a search from another list, so only the panel has the task.
  await page.goto("/#/today");
  await expect(
    page.getByRole("heading", { name: "Today", level: 1 }),
  ).toBeVisible();
  await Steps.blur(page);
  await page.keyboard.press("/");
  await page.keyboard.type("Grease the drum");
  await page.keyboard.press("Enter");
  await expect(page.locator(".panel")).toContainText("Grease the drum");
  await page.keyboard.press("Shift+E");
  await expect(page.locator(".menu-card [aria-busy]")).toBeAttached();
  await expect(page.locator(".done-earlier")).toHaveCount(0);
  arrival.resolve(null);
  await expect(page.locator(".done-earlier")).toBeVisible();
});

test("UX-205 what a program says was done before is in the history, on its day", async ({
  page,
  request,
}) => {
  await Accounts.signIn(page);
  await Steps.openSettings(page, "Integrations");
  const form = page.getByRole("form", { name: "New Token" });
  await form.getByLabel("Add and change tasks").check();
  await form.getByLabel("Name").fill("Tidebook");
  await form.getByRole("button", { name: "Create Token" }).click();
  const secret = page.getByRole("textbox", { name: "New Token" });
  await expect(secret).toHaveValue(/^waymark_/);
  const headers = { authorization: `Bearer ${await secret.inputValue()}` };
  const added = await request.post("/api/v1/tasks", {
    headers,
    data: { line: "Scrape the keel every 30 days" },
  });
  const id = /"id":"([^"]+)"/.exec(await added.text())?.[1] ?? "";
  const told = await request.post(`/api/v1/tasks/${id}/completions`, {
    headers,
    data: { completions: [{ on: "2026-08-03" }] },
  });
  expect(await told.json()).toMatchObject({ recorded: 1, skipped: 0 });
  await page.goto(`/#/history/task/${id}`);
  const main = page.getByRole("main");
  await expect(main).toContainText("Aug 3");
  await expect(main).toContainText("You completed Scrape the keel");
  await expect(main).not.toContainText("done on");
  await page.goto("/#/settings/integrations");
  await page.getByRole("button", { name: "Revoke Tidebook" }).click();
  await Steps.confirm(page, "Revoke", "Tidebook");
});

test("UX-206 what was undone can be redone, step by step, with the keys", async ({
  page,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Forecastle");
  await Steps.capture(page, "Splice the painter");
  await Steps.capture(page, "Whip the painter");
  await Steps.blur(page);
  const rows = page.locator("main li.task");
  const message = page.locator(".toast");
  await page
    .getByRole("checkbox", { name: "Complete Splice the painter" })
    .click();
  await expect(rows).toHaveCount(1);
  await page
    .getByRole("checkbox", { name: "Complete Whip the painter" })
    .click();
  await expect(rows).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(rows).toHaveText([/Whip the painter/]);
  await page.keyboard.press("Control+z");
  await expect(rows).toHaveCount(2);
  await page.keyboard.press("Control+y");
  await expect(message).toContainText("Redid: ");
  await expect(rows).toHaveText([/Whip the painter/]);
  await page.keyboard.press("Control+y");
  await expect(rows).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await expect(message).toContainText("Nothing to redo.");
  // Redoing is a step that can be undone, and so on.
  await page.keyboard.press("Control+z");
  await expect(rows).toHaveText([/Whip the painter/]);
  // Search has both.
  for (const [command, count] of [
    ["Redo", 0],
    ["Undo", 1],
  ] as const) {
    await page.keyboard.press("/");
    const search = page.getByRole("dialog", { name: "Search" });
    await search.getByRole("textbox").fill(command);
    await search.getByRole("button", { name: command }).first().click();
    await expect(rows).toHaveCount(count);
  }
  // While something is typed, the keys are for the text.
  const line = page.getByRole("textbox", { name: "Add Task" });
  await line.click();
  await page.keyboard.type("Tar");
  await expect(line).toHaveValue("Tar");
  await page.keyboard.press("Control+z");
  await expect(line).not.toHaveValue("Tar");
  await page.keyboard.press("Control+y");
  await expect(line).toHaveValue("Tar");
  await expect(rows).toHaveText([/Whip the painter/]);
  // Something new ends what could be redone.
  await line.fill("Coil the painter");
  await line.press("Enter");
  await expect(rows).toHaveCount(2);
  await Steps.blur(page);
  await page.keyboard.press("Control+y");
  await expect(message).toContainText("Nothing to redo.");
  await expect(rows).toHaveCount(2);
  await Steps.synced(page);
  await page.reload();
  await expect(rows).toHaveCount(2);
});

test("UX-206 a message that something was undone offers to redo it, on a phone too", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Fiddlehead");
  await Steps.capture(page, "Varnish the tiller");
  await Steps.synced(page);
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto(`/${new URL(page.url()).hash}`);
  const row = phone.locator("main li.task", { hasText: "Varnish the tiller" });
  const message = phone.locator(".toast");
  const offer = (name: "Undo" | "Redo"): Locator =>
    message.getByRole("button", { name, exact: true });
  await phone
    .getByRole("checkbox", { name: "Complete Varnish the tiller" })
    .tap();
  await expect(row).toHaveCount(0);
  // Undo pressed twice at once does not undo and redo.
  await offer("Undo").dblclick();
  await expect(message).toContainText("Undid: ");
  await expect(row).toHaveCount(1);
  await offer("Redo").tap();
  await expect(message).toContainText("Redid: ");
  await expect(row).toHaveCount(0);
  // A click counts as one press, however soon after the tap on Redo.
  await offer("Undo").click();
  await expect(row).toHaveCount(1);
  await Steps.synced(phone);
  await close();
});

test("UX-207 on a phone the audit trail of a task is in front of it, and one step leads back", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Bowsprit");
  await Steps.capture(page, "Grease the winch");
  await Steps.synced(page);
  const address = new URL(page.url()).hash;
  const { phone, close } = await Doings.openPhone(browser);
  await phone.goto(`/${address}`);
  const panel = phone.locator(".panel");
  const trail = phone.getByRole("main", {
    name: "Audit trail of Grease the winch",
  });
  const openTrail = async (): Promise<void> => {
    await panel.getByRole("button", { name: "More for This Task" }).tap();
    await panel.getByRole("link", { name: "Audit trail" }).tap();
    await expect(trail).toContainText("You added");
    await expect(panel).toHaveCount(0);
    await expect(phone.locator(".menu-card")).toHaveCount(0);
  };
  await phone
    .locator("main li.task", { hasText: "Grease the winch" })
    .locator(".task-body")
    .tap();
  await openTrail();
  await trail.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(panel).toContainText("Grease the winch");
  await expect(phone.locator(".menu-card")).toHaveCount(0);
  await openTrail();
  await phone.goBack();
  await expect(panel).toContainText("Grease the winch");
  expect(new URL(phone.url()).hash).toBe(address);
  // Back from the task is the list, as ever.
  await phone.goBack();
  await expect(panel).toHaveCount(0);
  await expect(
    phone.getByRole("heading", { name: "Bowsprit", level: 1 }),
  ).toBeVisible();

  // Opened again from its trail, it is over that, and goes back to it.
  const row = phone.locator("main li.task", { hasText: "Grease the winch" });
  await row.locator(".task-body").tap();
  await openTrail();
  const again = trail.getByRole("button", { name: "Grease the winch" }).first();
  await again.tap();
  await expect(panel).toContainText("Grease the winch");
  await phone.goBack();
  await expect(panel).toHaveCount(0);
  await expect(trail).toBeVisible();
  await again.tap();
  await panel.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(panel).toHaveCount(0);
  await again.tap();
  await openTrail();
  await trail.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(panel).toContainText("Grease the winch");
  await phone.goBack();
  await expect(panel).toHaveCount(0);
  await expect(row).toBeVisible();

  // Another way from the trail leaves the task as well.
  await phone
    .locator("main li.task", { hasText: "Grease the winch" })
    .locator(".task-body")
    .tap();
  await openTrail();
  const bar = phone.getByRole("navigation", { name: "Quick Access" });
  await bar.getByRole("button", { name: "Projects" }).tap();
  await bar.getByRole("link", { name: "Inbox" }).tap();
  await expect(
    phone.getByRole("heading", { name: "Inbox", level: 1 }),
  ).toBeVisible();
  await expect(panel).toHaveCount(0);
  await close();

  // On a wide window the task stays beside its trail, and the menu is shut.
  await Steps.open(
    page.locator("main li.task", { hasText: "Grease the winch" }),
  );
  await page.getByRole("button", { name: "More for This Task" }).click();
  await page
    .locator(".panel")
    .getByRole("link", { name: "Audit trail" })
    .click();
  await expect(
    page.getByRole("main", { name: "Audit trail of Grease the winch" }),
  ).toContainText("You added");
  await expect(page.locator(".panel .menu-card")).toHaveCount(0);
  await expect(page.locator(".panel")).toContainText("Grease the winch");
});

test("UX-208 a message on a phone does not cover an open menu, and both can be used", async ({
  page,
  browser,
}) => {
  await Accounts.signIn(page);
  await Steps.newProject(page, "Lazarette");
  await Steps.capture(page, "Empty the locker");
  await Steps.capture(page, "Scrub the locker");
  await Steps.synced(page);
  const { phone, close } = await Doings.openPhone(browser);
  // The message stays as long as the test needs it, and not six seconds.
  await phone.addInitScript(() => {
    const wait = window.setTimeout.bind(window);
    Object.assign(window, {
      setTimeout: (work: () => void, delay = 0): number =>
        wait(work, delay === 6_000 ? 600_000 : delay),
    });
  });
  await phone.goto(`/${new URL(page.url()).hash}`);
  await phone.reload();
  await phone
    .getByRole("checkbox", { name: "Complete Scrub the locker" })
    .tap();
  const message = phone.locator(".toast");
  const row = phone.locator("main li.task", { hasText: "Empty the locker" });
  await row.locator(".task-body").tap();
  await phone
    .locator(".panel")
    .getByRole("button", { name: "More for This Task" })
    .tap();
  const card = phone.locator(".panel .menu-card");
  await expect(card.getByRole("button", { name: "Delete" })).toBeVisible();
  await expect(message).toBeVisible();
  await expect
    .poll(async () => {
      const [above, below] = [
        await message.boundingBox(),
        await card.boundingBox(),
      ];
      return above !== null && below !== null
        ? above.y >= 0 && above.y + above.height <= below.y
        : null;
    })
    .toBe(true);
  // However long it is and however low the screen, it stays clear of the menu.
  await phone.setViewportSize({ width: 375, height: 400 });
  await message.locator("span").evaluate((text) => {
    text.textContent = "Grommet ".repeat(80);
  });
  await expect
    .poll(async () => {
      const above = await message.boundingBox();
      const below = await card.boundingBox();
      return above !== null && below !== null
        ? below.y - above.y - above.height
        : -1;
    })
    .toBeGreaterThanOrEqual(0);
  await phone.setViewportSize({ width: 375, height: 740 });
  // Its button works there, and the menu stays.
  await message.getByRole("button", { name: "Undo", exact: true }).tap();
  await expect(message).toContainText("Undid: ");
  await expect(card).toBeVisible();
  await phone.goBack();
  await expect(card).toHaveCount(0);
  await expect(message).toBeVisible();
  await close();
});
