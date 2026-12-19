/** @file End-to-end evidence for the UX contract (docs/design/ux-contract.md). */

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { connect, type AddressInfo } from "node:net";

import { expect, test, type Locator } from "@playwright/test";

import {
  blur,
  capture,
  invite,
  more,
  newProject,
  signIn,
  synced,
} from "./helpers.js";

test.describe.configure({ mode: "serial" });

// Tests share one account: closing the page before a change is sent would lose
// the change and leave the next test with the state it meant to undo.
test.afterEach(async ({ page }) => {
  await synced(page);
});

test("UX-01 first run creates the owner account and opens the workspace", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Create Your Account" }),
  ).toBeVisible();
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
});

test("UX-14 an empty view says what to do next", async ({ page }) => {
  await signIn(page);
  await page.goto("/#/upcoming");
  await expect(
    page.getByText("Nothing here yet. Type a task above to add one."),
  ).toBeVisible();
});

test("UX-02 one typed line becomes a task with its date, project, label, and priority", async ({
  page,
}) => {
  await signIn(page);
  await page
    .getByRole("navigation", { name: "Projects" })
    .getByRole("button", { name: "New Project" })
    .click();
  await page.getByRole("textbox", { name: "New Project" }).fill("Home");
  await page.getByRole("textbox", { name: "New Project" }).press("Enter");
  await page.getByRole("link", { name: /^Inbox/ }).click();
  const input = page.getByRole("textbox", { name: "Add Task" });
  await input.fill("Pay rent tomorrow 9am #Home p1 @bills");
  const chips = page.getByRole("list", { name: "Recognized Details" });
  await expect(chips).toContainText("Due: tomorrow 9am");
  await expect(chips).toContainText("Project: #Home");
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
  await signIn(page);
  const input = page.getByRole("textbox", { name: "Add Task" });
  await input.fill("Read Monday Morning Memo");
  await page.getByRole("button", { name: /Due: Monday/ }).click();
  await input.press("Enter");
  await expect(
    page.locator("li.task", { hasText: "Read Monday Morning Memo" }),
  ).not.toContainText("Monday 9");
});

test("UX-04 Today lists today's tasks and dates new ones today", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/#/today");
  await capture(page, "Water plants");
  const row = page.locator("li.task", { hasText: "Water plants" });
  await expect(row).toContainText("Today");
  await expect(
    page.getByRole("heading", { name: "Today", level: 1 }),
  ).toBeVisible();
});

test("UX-05 completing a task offers Undo, which brings it back", async ({
  page,
}) => {
  await signIn(page);
  await capture(page, "Sort mail");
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
  await signIn(page);
  await capture(page, "Old errand");
  await page
    .locator("li.task", { hasText: "Old errand" })
    .getByRole("button", { name: /Old errand/ })
    .click();
  await page
    .getByRole("complementary", { name: "Task Details" })
    .getByRole("button", { name: "Delete" })
    .click();
  await page.getByRole("link", { name: "Trash" }).click();
  await page
    .locator("li.task", { hasText: "Old errand" })
    .getByRole("button", { name: "Restore" })
    .click();
  await page.getByRole("link", { name: /^Inbox/ }).click();
  await expect(page.locator("li.task", { hasText: "Old errand" })).toHaveCount(
    1,
  );
});

test("UX-07 the keyboard selects, prioritizes, opens, completes, and shows help", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/#/query/search%3A%20Keyboard");
  await page.goto("/#/inbox");
  await capture(page, "Keyboard task");
  await blur(page);
  await page.keyboard.press("k");
  const row = page.locator("li.task", { hasText: "Keyboard task" });
  await expect(row).toHaveClass(/selected/);
  await page.keyboard.press("2");
  await expect(row.getByRole("checkbox")).toHaveClass(/p2/);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("complementary", { name: "Task Details" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("complementary", { name: "Task Details" }),
  ).toHaveCount(0);
  await page.keyboard.press("c");
  await expect(row).toHaveCount(0);
  await page.keyboard.press("?");
  await expect(
    page.getByRole("dialog", { name: "Keyboard Shortcuts" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Keyboard Shortcuts" }),
  ).toHaveCount(0);
  await page.keyboard.press("g");
  await page.keyboard.press("t");
  await expect(page).toHaveURL(/#\/today$/);
});

test("UX-08 the palette runs a query that can be saved as a view", async ({
  page,
}) => {
  await signIn(page);
  await page.keyboard.press("Control+k");
  const search = page.getByRole("textbox", { name: "Search or Run a Command" });
  await search.fill("#Home & p1");
  await page.getByRole("button", { name: /Run as Query/ }).click();
  await expect(page.locator("li.task", { hasText: "Pay rent" })).toHaveCount(1);
  await page.getByRole("button", { name: "Save as View" }).click();
  await page
    .getByRole("textbox", { name: "Save as View" })
    .fill("Urgent at Home");
  await page.getByRole("textbox", { name: "Save as View" }).press("Enter");
  await page
    .getByRole("navigation", { name: "Views" })
    .getByRole("link", { name: "Urgent at Home" })
    .click();
  await expect(page.locator("li.task", { hasText: "Pay rent" })).toHaveCount(1);
});

test("UX-12 a broken query explains itself without breaking the view", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/#/query/today%20%26%20(");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Add Task" })).toBeVisible();
});

test("UX-09 a task is edited as one line in its panel", async ({ page }) => {
  await signIn(page);
  await capture(page, "Draft letter");
  await page
    .locator("li.task", { hasText: "Draft letter" })
    .getByRole("button", { name: /Draft letter/ })
    .click();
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
  await signIn(page);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await more(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Garden");
  await page.getByRole("textbox", { name: "Add section" }).press("Enter");
  await capture(page, "Weed beds /Garden");
  await expect(
    page
      .getByRole("region", { name: "Garden" })
      .locator("li.task", { hasText: "Weed beds" }),
  ).toBeVisible();
  await page
    .locator("li.task", { hasText: "Weed beds" })
    .getByRole("button", { name: /Weed beds/ })
    .click();
  const subtask = page.getByRole("textbox", { name: "Add Sub-task" });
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
  await signIn(page);
  await context.setOffline(true);
  await capture(page, "Offline idea");
  await expect(
    page.locator("li.task", { hasText: "Offline idea" }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("status").filter({ hasText: "Offline" }),
  ).toBeVisible({ timeout: 10_000 });
  await context.setOffline(false);
  await expect(
    page.getByRole("status").filter({ hasText: "Synced" }),
  ).toBeVisible({ timeout: 15_000 });
});

test("UX-11 changes reach another signed-in browser", async ({
  page,
  browser,
}) => {
  await signIn(page);
  await capture(page, "Shared thought");
  const other = await browser.newPage();
  await signIn(other);
  await expect(
    other.locator("li.task", { hasText: "Shared thought" }),
  ).toHaveCount(1);
  await other.close();
});

test("UX-15 a view's display options change it at once and are kept", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/#/inbox");
  await capture(page, "Display alpha @zeta");
  await capture(page, "Display beta @eta");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const options = page.getByRole("group", { name: "Display Options" });
  await options.getByLabel("Group By").selectOption("label");
  await expect(page.getByRole("region", { name: "@eta" })).toBeVisible();
  await expect(page.getByRole("region", { name: "@zeta" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "@eta" })).toBeVisible();
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await options.getByLabel("Group By").selectOption("default");
  await expect(page.getByRole("region", { name: "@eta" })).toHaveCount(0);
});

test("UX-16 completed tasks are listed by day and can be reopened", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/#/inbox");
  await capture(page, "Finish the fence");
  await page
    .getByRole("checkbox", { name: "Complete Finish the fence" })
    .click();
  await page.getByRole("link", { name: /^Completed/ }).click();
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

test("UX-17 favorites, the home view, and archiving keep the legend tidy", async ({
  page,
}) => {
  await signIn(page);
  const projects = page.getByRole("navigation", { name: "Projects" });
  await projects.getByRole("button", { name: "New Project" }).click();
  await page.getByRole("textbox", { name: "New Project" }).fill("Garden");
  await page.getByRole("textbox", { name: "New Project" }).press("Enter");
  await projects.getByRole("link", { name: "Garden", exact: true }).click();
  await more(page, "Favorite");
  await expect(
    page
      .getByRole("navigation", { name: "Favorites" })
      .getByRole("link", { name: "Garden" }),
  ).toBeVisible();
  await more(page, "Set as home");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("button", { name: "Favorite" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Set as home" })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("status").filter({ hasText: "Synced" }),
  ).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/#\/project\//);
  await more(page, "Archive");
  await expect(page.getByText("This project is archived.")).toBeVisible();
  await expect(
    projects.getByRole("link", { name: "Garden", exact: true }),
  ).toHaveCount(0);
  await more(page, "Unarchive");
  await expect(
    projects.getByRole("link", { name: "Garden", exact: true }),
  ).toBeVisible();
  await page.goto("/#/inbox");
  await page.getByRole("link", { name: /^Today/ }).click();
  await more(page, "Set as home");
});

test("UX-18 the theme and its colors are the account's, on every device", async ({
  page,
  browser,
}) => {
  await signIn(page);
  const root = page.locator("html");
  const icon = page.locator("link[rel='icon']");
  await expect(root).not.toHaveAttribute("data-theme", /.+/);
  await expect(icon).toHaveAttribute("href", /5fdc7a/i);

  const other = await (await browser.newContext()).newPage();
  await signIn(other);
  await page.getByRole("button", { name: /^Theme/ }).click();
  const dialog = page.getByRole("dialog", { name: "Theme" });
  await dialog.getByRole("radio", { name: "Dark" }).check();
  await dialog.getByText("Clear water and slate").click();
  await expect(dialog.getByRole("radio", { name: /Lake/ })).toBeChecked();
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(root).toHaveAttribute("data-palette", "lake");
  // The page, the logo, and the icon in the browser tab change together.
  await expect(page.locator(".brand rect").last()).toHaveAttribute(
    "fill",
    "#68cbfb",
  );
  await expect(icon).toHaveAttribute("href", /68cbfb/i);
  await expect(page.locator("body")).toHaveCSS("color", "rgb(236, 240, 243)");
  await dialog.getByRole("button", { name: "Close" }).click();
  await synced(page);

  await other.reload();
  const there = other.locator("html");
  await expect(there).toHaveAttribute("data-palette", "lake");
  await expect(there).toHaveAttribute("data-theme", "dark");
  await other.context().close();

  // The sign-in screen keeps it too, until someone else signs in.
  await page.reload();
  await expect(root).toHaveAttribute("data-palette", "lake");
  await page.getByRole("button", { name: /^Theme/ }).click();
  await dialog.getByText("Paper and pine").click();
  await dialog.getByRole("radio", { name: "System" }).check();
  await expect(root).not.toHaveAttribute("data-theme", /.+/);
  await synced(page);
});

test("UX-48 names are offered while a task is typed, and a new project can be made there", async ({
  page,
}) => {
  await signIn(page);
  await newProject(page, "Orchard Walls");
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
  await task.getByText("Mend the gate").click();
  const sub = page.getByRole("textbox", { name: "Add Sub-task" });
  await sub.pressSequentially("Oil it #in");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await sub.clear();

  // Making a project while a task's line is edited leaves the edit alone.
  const whole = page.getByRole("textbox", { name: "Task Line" });
  await whole.fill("Mend the green gate #Ironwork");
  await page.getByRole("option", { name: "Create project “Ironwork”" }).click();
  await expect(whole).toHaveValue("Mend the green gate #Ironwork ");
  await whole.press("Enter");
  await expect(whole).toHaveValue("Mend the green gate #Ironwork");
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
  await synced(page);
});

test("UX-49 what can be typed is shown by the line, and Help explains the rest", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/#/inbox");
  const line = page.getByRole("textbox", { name: "Add Task" });
  await line.fill("Half a thought tomorrow");
  await page
    .getByRole("list", { name: "Recognized Details" })
    .getByRole("button")
    .click();
  const legend = page.getByRole("note", { name: "What You Can Type" });
  for (const sign of ["#project", "@label", "/section", "p1", "!30m"]) {
    await expect(legend).toContainText(sign);
  }
  await legend.getByRole("link").click();
  const help = page.getByRole("main", { name: "Help" });
  for (const part of ["Typing a Task", "Finding Tasks", "Keyboard Shortcuts"]) {
    await expect(help.getByRole("region", { name: part })).toBeVisible();
  }
  await help.getByRole("button", { name: "Keyboard Shortcuts" }).click();
  await expect(help.getByText("Complete the Selected")).toBeInViewport();
  await expect(page.getByRole("link", { name: /^Help/ })).toContainText(
    /v\d+\.\d+\.\d+/,
  );
  await expect(help).toContainText(/Waymark \d+\.\d+\.\d+/);
  // What was being typed is still there afterwards.
  await page.getByRole("link", { name: "Inbox" }).first().click();
  await expect(line).toHaveValue("Half a thought tomorrow");
  await expect(
    page.getByRole("list", { name: "Recognized Details" }),
  ).toHaveCount(0);
  await line.clear();
  await page.goBack();
  await help.getByRole("link", { name: "today | overdue" }).click();
  await expect(page.getByRole("main")).toContainText("today | overdue");
});

test("UX-19 marked tasks change together and undo together", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/#/inbox");
  await capture(page, "Bulk one");
  await capture(page, "Bulk two");
  await capture(page, "Bulk three");
  const row = (title: string): Locator =>
    page.locator("li.task", { hasText: title });
  await row("Bulk one")
    .locator(".task-body")
    .click({ modifiers: ["Shift"] });
  await row("Bulk two")
    .locator(".task-body")
    .click({ modifiers: ["Shift"] });
  const bar = page.getByRole("toolbar", { name: "Bulk Actions" });
  await expect(bar.getByRole("status")).toHaveText("2 tasks marked");
  await bar.getByLabel("Priority").selectOption("1");
  await expect(bar).toHaveCount(0);
  await expect(row("Bulk one")).toHaveClass(/prio-1/);
  await expect(row("Bulk two")).toHaveClass(/prio-1/);
  await expect(row("Bulk three")).toHaveClass(/prio-4/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row("Bulk one")).toHaveClass(/prio-4/);
  await expect(row("Bulk two")).toHaveClass(/prio-4/);
  await blur(page);
  await row("Bulk three")
    .locator(".task-body")
    .click({ modifiers: ["Shift"] });
  await blur(page);
  await page.keyboard.press("k");
  await page.keyboard.press("x");
  await expect(bar.getByRole("status")).toHaveText("2 tasks marked");
  await page.keyboard.press("c");
  await expect(row("Bulk two")).toHaveCount(0);
  await expect(row("Bulk three")).toHaveCount(0);
  await expect(row("Bulk one")).toHaveCount(1);
});

test("UX-20 a list can be written and edited as plain text", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);
  await page.goto("/#/inbox");
  const capture = page.getByRole("textbox", { name: "Add Task" });
  await capture.focus();
  await page.evaluate(() =>
    navigator.clipboard.writeText("Text trip p2\n  Text socks\nText taxi"),
  );
  await page.keyboard.press("ControlOrMeta+v");
  const dialog = page.getByRole("dialog", { name: "Add Tasks from Text" });
  await dialog.getByRole("button", { name: "Add 3 tasks" }).click();
  const row = (title: string): Locator =>
    page.locator("li.task", { hasText: title });
  await expect(row("Text trip")).toHaveClass(/prio-2/);
  await expect(row("Text socks")).toHaveClass(/branch/);
  await more(page, "Edit as text");
  const editor = page
    .getByRole("dialog", { name: "Edit Inbox as Text" })
    .getByRole("textbox", { name: "List as Text" });
  const text = await editor.inputValue();
  expect(text).toContain("Text trip p2\n  Text socks\nText taxi");
  await editor.fill(
    text
      .replace("Text taxi", "Text taxi tomorrow")
      .replace("  Text socks\n", ""),
  );
  await editor.press("ControlOrMeta+Enter");
  await expect(row("Text socks")).toHaveCount(0);
  await expect(row("Text taxi")).toContainText("Tomorrow");
});

test("UX-21 tasks move by dragging, on a list or a board, and by keyboard", async ({
  page,
}) => {
  await signIn(page);
  const projects = page.getByRole("navigation", { name: "Projects" });
  await projects.getByRole("button", { name: "New Project" }).click();
  await page.getByRole("textbox", { name: "New Project" }).fill("Moves");
  await page.getByRole("textbox", { name: "New Project" }).press("Enter");
  await projects.getByRole("link", { name: "Moves", exact: true }).click();
  await more(page, "Add section");
  await page.getByRole("textbox", { name: "Add section" }).fill("Later");
  await page.getByRole("textbox", { name: "Add section" }).press("Enter");
  await capture(page, "Move one");
  await capture(page, "Move two");
  const titles = page.locator("li.task .task-title");
  const body = (title: string): Locator =>
    page.locator("li.task", { hasText: title }).locator(".task-body");
  await body("Move two").dragTo(body("Move one"), {
    targetPosition: { x: 20, y: 4 },
  });
  await expect(titles).toHaveText(["Move two", "Move one"]);
  await blur(page);
  await body("Move one").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+ArrowUp");
  await expect(titles).toHaveText(["Move one", "Move two"]);
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page
    .getByRole("group", { name: "Display Options" })
    .getByLabel("Layout")
    .selectOption("board");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const later = page.getByRole("region", { name: "Later" });
  await expect(later).toHaveClass(/column/);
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
  await signIn(page);
  await page.goto("/#/inbox");
  await capture(page, "Fix the gate");
  await page
    .locator("li.task", { hasText: "Fix the gate" })
    .locator(".task-body")
    .click();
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
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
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

test("UX-23 a reminder written in the task line alerts, snoozes, and waits in the list", async ({
  page,
}) => {
  // The reminder goes off on the next whole minute, checked by the real server.
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto("/#/inbox");
  const next = new Date(Date.now() + 70_000);
  const time = `${String(next.getHours()).padStart(2, "0")}:${String(next.getMinutes()).padStart(2, "0")}`;
  const input = page.getByRole("textbox", { name: "Add Task" });
  await input.fill(`Check the oven !${time}`);
  await expect(
    page.getByRole("list", { name: "Recognized Details" }),
  ).toContainText(`Reminder: !${time}`);
  await input.press("Enter");
  await expect(
    page.locator("li.task", { hasText: "Check the oven" }),
  ).toContainText("1 Reminder");
  const alert = page.getByRole("alert").filter({ hasText: "Reminder" });
  await expect(alert).toContainText("Check the oven", { timeout: 100_000 });
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expect(bell).toContainText("1");
  await alert.getByRole("button", { name: "Snooze 10 Minutes" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByText(/^Snoozed until/)).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await bell.click();
  const list = page.getByRole("dialog", { name: "Notifications" });
  await list.getByRole("button", { name: "Complete", exact: true }).click();
  await expect(list).toContainText("Completed");
  await expect(
    list.getByRole("button", { name: "Mark All as Read" }),
  ).toHaveCount(0);
});

/** A push subscription the page believes in; a test browser has no push service to ask. */
function fakePushManager(): void {
  let current: object | null = null;
  const endpoint = "https://push.example.com/e2e";
  const subscription = {
    endpoint,
    toJSON: () => ({ endpoint, keys: { p256dh: "key", auth: "secret" } }),
    unsubscribe: () => {
      current = null;
      return Promise.resolve(true);
    },
  };
  Object.assign(PushManager.prototype, {
    subscribe: () => {
      current = subscription;
      return Promise.resolve(subscription);
    },
    getSubscription: () => Promise.resolve(current),
  });
}

test("UX-24 reminders can reach this device while Waymark is closed", async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(["notifications"]);
  await page.addInitScript(fakePushManager);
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
  await signIn(page);
  await page.waitForFunction(async () => {
    const { active } = await navigator.serviceWorker.ready;
    return active?.state === "activated";
  });
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await page.getByText("Notification Settings").click();
  const device = page.getByRole("group", { name: "This Device" });
  await device.getByRole("button", { name: "Turn On Notifications" }).click();
  await expect(device).toContainText("even when Waymark is closed");
  await expect(
    device.getByRole("button", { name: "Send a Test" }),
  ).toBeVisible();

  const registrationId = await registered;
  const push = (message: object): Promise<unknown> =>
    cdp.send("ServiceWorker.deliverPushMessage", {
      origin: baseURL ?? "",
      registrationId,
      data: JSON.stringify(message),
    });
  const shown = (): Promise<string[]> =>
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
  await signIn(page);
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await page.getByText("Notification Settings").click();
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
  await synced(page);
  await email.getByRole("button", { name: "Send a Test" }).click();
  await expect(page.getByText("Sent a test to sam@example.com.")).toBeVisible();
  await page.reload();
  await synced(page);
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await page.getByText("Notification Settings").click();
  await expect(page.getByLabel("Daily Plan")).toHaveValue("08:00");
  await email.getByRole("button", { name: "Turn Off" }).click();
  await expect(
    email.getByRole("button", { name: "Set Address" }),
  ).toBeVisible();
});

test("UX-26 a view can be a calendar where tasks are planned by dragging", async ({
  page,
}) => {
  await signIn(page);
  const projects = page.getByRole("navigation", { name: "Projects" });
  await projects.getByRole("button", { name: "New Project" }).click();
  await page.getByRole("textbox", { name: "New Project" }).fill("Planner");
  await page.getByRole("textbox", { name: "New Project" }).press("Enter");
  await projects.getByRole("link", { name: "Planner", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Planner" }),
  ).toBeVisible();
  await capture(page, "Write report");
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
  await expect(
    page.getByRole("complementary").getByRole("textbox").first(),
  ).toHaveValue(/10am.*1h30m|1h30m.*10am/);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^Add Task on .* at 1pm$/ }).click();
  const add = page.getByRole("textbox", { name: /^New Task on .* at 1pm$/ });
  await add.fill("Lunch walk");
  await add.press("Enter");
  await expect(
    page.locator(".cal-block", { hasText: "Lunch walk" }),
  ).toContainText("1pm");

  await layout("Calendar Month");
  await expect(page.locator(".cal-cell.today")).toContainText("Write report");
  await page.getByRole("button", { name: "Later", exact: true }).click();
  await expect(page.locator(".cal-cell.today")).toHaveCount(0);
  await page.getByRole("button", { name: "Today", exact: true }).click();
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
  await signIn(page);
  const projects = page.getByRole("navigation", { name: "Projects" });
  await projects.getByRole("button", { name: "New Project" }).click();
  await page.getByRole("textbox", { name: "New Project" }).fill("Ledger");
  await page.getByRole("textbox", { name: "New Project" }).press("Enter");
  await projects.getByRole("link", { name: "Ledger", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Ledger" }),
  ).toBeVisible();
  await capture(page, "Beta p1 for 45m");
  await capture(page, "Alpha p3");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const options = page.getByRole("group", { name: "Display Options" });
  await options.getByLabel("Layout").selectOption("Table");
  await options.getByRole("checkbox", { name: "Duration" }).check();
  await options.getByRole("checkbox", { name: "Project" }).uncheck();
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const table = page.getByRole("table", { name: "Ledger" });
  await expect(table.getByRole("columnheader")).toHaveText([
    "Task",
    "Due",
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
  await titles.first().click();
  await expect(
    page.getByRole("complementary").getByRole("textbox").first(),
  ).toHaveValue(/Beta/);
});

test("UX-28 another calendar app can read dated tasks through a secret link", async ({
  page,
  request,
}) => {
  await signIn(page);
  await capture(page, "Feed the cat today 6pm");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  const layout = page
    .getByRole("group", { name: "Display Options" })
    .getByLabel("Layout");
  await layout.selectOption("Calendar Day");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await synced(page);
  await page.getByText("Calendar Feed").click();
  await page.getByRole("button", { name: "Make Link" }).click();
  const link = await page.getByRole("textbox", { name: "Link" }).inputValue();
  expect(await (await request.get(link)).text()).toContain(
    "SUMMARY:Feed the cat",
  );
  await page.getByRole("button", { name: "Turn Off" }).click();
  await expect(page.getByRole("button", { name: "Make Link" })).toBeVisible();
  expect((await request.get(link)).status()).toBe(404);
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await layout.selectOption("List");
});

test("UX-29 the owner invites people by link and can remove them", async ({
  page,
  browser,
}) => {
  await signIn(page);
  await page.getByRole("button", { name: "e2e", exact: true }).click();
  const people = page.getByRole("dialog", { name: "People" });
  await people.getByRole("button", { name: "Make Invite Link" }).click();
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
  await guest.getByLabel("Password").fill("robin-password-123");
  await guest.getByRole("button", { name: "Create Account" }).click();
  await synced(guest);
  await expect(
    guest.getByText("Nothing due today. The trail is clear."),
  ).toBeVisible();
  await capture(guest, "Robin only");
  await synced(guest);

  await people.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Robin only")).toHaveCount(0);
  await page.getByRole("button", { name: "e2e", exact: true }).click();
  await people.getByRole("button", { name: "Remove Robin…" }).click();
  await people
    .getByRole("button", { name: "Remove Robin", exact: true })
    .click();
  await expect(people.getByRole("listitem")).toHaveCount(1);
  await people.getByRole("button", { name: "Close" }).click();
  await guest.reload();
  await expect(guest.getByRole("button", { name: "Sign In" })).toBeVisible();
  await context.close();
});

test("UX-30 a project can be shared with a role, and left again", async ({
  page,
  browser,
}) => {
  await signIn(page);
  const { context, guest } = await invite(page, browser, "Sky");

  await newProject(page, "Trip");
  await capture(page, "Book the ferry");
  await synced(page);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("dialog", { name: "Share Trip" });
  await share.getByLabel("Role", { exact: true }).selectOption("Can View");
  await share.getByRole("button", { name: "Add", exact: true }).click();
  await expect(share.getByRole("listitem")).toHaveCount(2);

  await guest.reload();
  await guest.getByRole("link", { name: "Trip", exact: true }).click();
  const ferry = guest.locator("li.task", { hasText: "Book the ferry" });
  await expect(ferry).toBeVisible();
  await expect(
    guest.getByText("You can read this project, but not change it."),
  ).toBeVisible();
  await expect(guest.getByRole("textbox", { name: "Add Task" })).toHaveCount(0);
  await ferry.getByRole("checkbox").click();
  await expect(
    guest.getByText("You can view what is shared here, but not change it"),
  ).toBeVisible();

  await share.getByLabel("Role of Sky").selectOption("Can Edit");
  await expect(share.getByLabel("Role of Sky")).toHaveValue("editor");
  await share.getByRole("button", { name: "Close" }).click();
  await guest.reload();
  await expect(ferry).toBeVisible();
  await capture(guest, "Pack light");
  await synced(guest);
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
  await signIn(page);
  const { context, guest } = await invite(page, browser, "Rowan");
  await newProject(page, "Harvest");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("dialog", { name: "Share Harvest" });
  await share.getByLabel("Person").selectOption("Rowan");
  await share.getByRole("button", { name: "Add", exact: true }).click();
  await expect(share.getByRole("listitem")).toHaveCount(2);
  await share.getByRole("button", { name: "Close" }).click();

  await capture(page, "Pick the pears today +Rowan");
  const pears = page.locator("li.task", { hasText: "Pick the pears" });
  await expect(pears.locator(".assignee")).toHaveText("+Rowan");
  await synced(page);
  await page.getByRole("link", { name: "Today" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Today" }),
  ).toBeVisible();
  await expect(pears).toHaveCount(0);

  await guest.reload();
  await guest.getByRole("link", { name: "Today" }).click();
  const theirs = guest.locator("li.task", { hasText: "Pick the pears" });
  await expect(theirs).toBeVisible();
  await theirs.locator(".task-body").click();
  await guest.getByLabel("Assignee").selectOption("Anyone");
  await expect(theirs.locator(".assignee")).toHaveCount(0);
  await synced(guest);
  await page.reload();
  await expect(pears).toBeVisible();
  await context.close();
});

test("UX-32 people hear when they are mentioned or given a task, and can react", async ({
  page,
  browser,
}) => {
  await signIn(page);
  const { context, guest } = await invite(page, browser, "Linden");
  await newProject(page, "Orchard");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("dialog", { name: "Share Orchard" });
  await share.getByLabel("Person").selectOption("Linden");
  await share.getByRole("button", { name: "Add", exact: true }).click();
  await expect(share.getByRole("listitem")).toHaveCount(2);
  await share.getByRole("button", { name: "Close" }).click();
  await capture(page, "Prune the apple tree +Linden");
  await page
    .locator("li.task", { hasText: "Prune the apple tree" })
    .locator(".task-body")
    .click();
  const panel = page.locator(".comments").last();
  await panel.getByRole("button", { name: "+Linden" }).click();
  await panel.getByLabel("Add Comment").pressSequentially("is Friday fine?");
  await panel.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(panel.locator(".mention")).toHaveText("+Linden");
  await synced(page);

  await guest.reload();
  await guest.getByRole("button", { name: /^Notifications/ }).click();
  const list = guest.getByRole("dialog", { name: "Notifications" });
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
  await synced(guest);
  await page.reload();
  await page
    .locator("li.task", { hasText: "Prune the apple tree" })
    .locator(".task-body")
    .click();
  await expect(
    page.getByRole("button", { name: "Thumbs Up: Linden" }),
  ).toHaveText("👍 1");
  await context.close();
});

test("UX-33 a team shares its projects, folders, and labels with everyone in it", async ({
  page,
  browser,
}) => {
  await signIn(page);
  const { context, guest } = await invite(page, browser, "Juniper");
  await page.getByRole("button", { name: "e2e", exact: true }).click();
  const people = page.getByRole("dialog", { name: "People" });
  await people.getByRole("button", { name: "New Team" }).click();
  await people.getByRole("textbox", { name: "New Team" }).fill("Crew");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Crew" }),
  ).toBeVisible();

  const add = async (button: string, text: string): Promise<void> => {
    await more(page, button);
    await page.getByRole("textbox", { name: button }).fill(text);
    await page.keyboard.press("Enter");
  };
  await add("Add folder", "Signposts");
  await add("Add project", "North Trail");
  const crew = page.getByRole("navigation", { name: "Crew" });
  await crew.getByRole("link", { name: "North Trail" }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByLabel("Place").selectOption("Crew / Signposts");
  await capture(page, "Paint the arrows @weatherproof");
  await page.getByRole("link", { name: "@weatherproof" }).first().click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByLabel("Team", { exact: true }).selectOption("Crew");
  await expect(crew.getByRole("link", { name: "@weatherproof" })).toBeVisible();

  await crew.getByRole("link", { name: "Crew", exact: true }).click();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const share = page.getByRole("dialog", { name: "Share Crew" });
  await share.getByLabel("Person").selectOption("Juniper");
  await share.getByRole("button", { name: "Add", exact: true }).click();
  await expect(share.getByRole("listitem")).toHaveCount(2);
  await share.getByRole("button", { name: "Close" }).click();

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
  await capture(guest, "Buy varnish");
  await synced(guest);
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

test("UX-34 history shows who did what, where, and when", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);
  await newProject(page, "Logbook");
  await capture(page, "Sharpen the axe");
  await page
    .locator("li.task", { hasText: "Sharpen the axe" })
    .getByRole("checkbox")
    .click();
  await synced(page);
  await more(page, "History");
  await expect(
    page.getByRole("heading", { level: 1, name: "History of Logbook" }),
  ).toBeVisible();
  const lines = page.locator(".history li");
  await expect(lines).toHaveText([
    /You completed Sharpen the axe/,
    /You added Sharpen the axe/,
    /You added Logbook/,
  ]);
  await page.getByRole("button", { name: "Copy as Markdown" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("You completed **Sharpen the axe**");

  await page.getByLabel("Kind", { exact: true }).selectOption("Completed");
  await expect(lines).toHaveCount(1);
  await lines.getByRole("button", { name: "Sharpen the axe" }).click();
  await page
    .getByRole("complementary", { name: "Task Details" })
    .getByRole("link", { name: "History" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "History of Sharpen the axe" }),
  ).toBeVisible();

  await context.setOffline(true);
  await page.getByLabel("Project", { exact: true }).selectOption("Logbook");
  await expect(page.getByRole("alert")).toContainText(
    "History comes from the server",
  );
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try Again" }).click();
  await expect(lines).toHaveText([/You completed Sharpen the axe/]);
});

test("UX-35 progress stays hidden until it is turned on, then counts what was finished", async ({
  page,
}) => {
  await signIn(page);
  const nav = page.getByRole("link", { name: "Progress", exact: true });
  await expect(page.getByRole("link", { name: "History" })).toBeVisible();
  await expect(nav).toHaveCount(0);

  await page.goto("/#/progress");
  await page.getByRole("button", { name: "Turn On Progress" }).click();
  await expect(nav).toBeVisible();
  const today = page.getByRole("region", { name: "Today" });
  const before = Number(await today.locator("strong").textContent());

  await newProject(page, "Hedgerow");
  await capture(page, "Prune the apple tree");
  await capture(page, "Order new stakes");
  await page
    .locator("li.task", { hasText: "Prune the apple tree" })
    .getByRole("checkbox")
    .click();
  await synced(page);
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
});

test("UX-36 a project can be kept as a template and started again, and goes in and out as CSV", async ({
  page,
}) => {
  await signIn(page);
  await newProject(page, "Canoe Week");
  const taskRow = (title: string): Locator =>
    page.locator("li.task", { hasText: title });
  await capture(page, "Rent a canoe tomorrow p1");
  await capture(page, "Return the canoe in 8 days");

  // Keep it as a template: dates count from its first day.
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Save as template" }).click();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved Canoe Week as a template")).toBeVisible();
  await page.getByRole("link", { name: "Templates" }).click();
  const card = page.getByRole("listitem", { name: "Canoe Week" });
  await card.getByText("2 tasks").click();
  await expect(card.locator("pre")).toHaveText(
    "Rent a canoe today p1\nReturn the canoe in 7 days",
  );

  // Change it as text, then start a project from it on a day of its own.
  await card.getByRole("button", { name: "Edit as Text" }).click();
  const text = page.getByRole("textbox", { name: "List as Text" });
  await text.fill(
    "Before:\nRent a canoe today p1\n  Ask for paddles\nAfter:\nReturn the canoe in 7 days",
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
  const dialog = page.getByRole("dialog", { name: "Add from Template" });
  await dialog.getByLabel("Template").selectOption("Weekly Review");
  await dialog.getByRole("button", { name: "Add Tasks" }).click();
  await expect(taskRow("Empty the inbox")).toBeVisible();
});

test("UX-37 everything goes out as one file and comes back in, and the server backs itself up", async ({
  page,
  browser,
}) => {
  await signIn(page);
  await newProject(page, "Attic Clearout");
  await capture(page, "Sort the old maps tomorrow p2");
  await synced(page);

  // Out as one file in an open format.
  await page.getByRole("button", { name: "Your Data" }).click();
  const dialog = page.getByRole("dialog", { name: "Your Data" });
  const saved = page.waitForEvent("download");
  await dialog.getByRole("link", { name: "Export Everything" }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe("waymark-export.zip");
  const bytes = await readFile(await download.path());
  await dialog.getByRole("button", { name: "Close" }).click();

  // Another account starts empty, and has it all after an import.
  const { context, guest } = await invite(page, browser, "Marlow");
  await guest.getByRole("button", { name: "Your Data" }).click();
  const theirs = guest.getByRole("dialog", { name: "Your Data" });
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
  await theirs.getByRole("button", { name: "Close" }).click();
  await guest.getByRole("link", { name: "Attic Clearout" }).click();
  await expect(
    guest.locator("li.task", { hasText: "Sort the old maps" }),
  ).toContainText("Tomorrow");
  await context.close();

  // The owner sees the daily backups, and can make one.
  await page.getByRole("button", { name: "Your Data" }).click();
  const backups = dialog.getByRole("list", { name: "Backups" });
  await expect(backups.getByRole("listitem").first()).toBeVisible();
  const before = await backups.getByRole("listitem").count();
  await dialog.getByRole("button", { name: "Back Up Now" }).click();
  await expect(backups.getByRole("listitem")).toHaveCount(before + 1);
});

test("UX-38 a token lets another program use the account until it is revoked", async ({
  page,
  request,
}) => {
  await signIn(page);
  await newProject(page, "Weather Station");
  await synced(page);
  await page.getByRole("link", { name: "Integrations" }).click();

  // The secret is shown once, when the token is made.
  const form = page.getByRole("form", { name: "New Token" });
  await form.getByLabel("Name").fill("Rain gauge");
  await form.getByLabel("Access").selectOption("Read and Change");
  await form.getByRole("button", { name: "Make Token" }).click();
  const secret = page.getByRole("textbox", { name: "New Token" });
  await expect(secret).toHaveValue(/^waymark_/);
  const headers = { authorization: `Bearer ${await secret.inputValue()}` };
  await expect(
    page.getByText(/Read and Change · Made .*never used/),
  ).toBeVisible();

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
  await page.getByRole("link", { name: "Integrations" }).click();
  await expect(secret).toBeHidden();
  await page.getByRole("button", { name: "Revoke Rain gauge" }).click();
  await page.getByRole("button", { name: "Revoke Rain gauge" }).click();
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
      const { type } = JSON.parse(Buffer.concat(chunks).toString()) as {
        type: string;
      };
      got.push({ type, signature: request.headers["webhook-signature"] });
      response.writeHead(204).end();
    });
  });
  await new Promise<void>((resolve) => {
    program.listen(0, "127.0.0.1", resolve);
  });
  const { port } = program.address() as AddressInfo;
  const address = `http://127.0.0.1:${String(port)}/hook`;

  await signIn(page);
  await page.getByRole("link", { name: "Integrations" }).click();
  const form = page.getByRole("form", { name: "New Webhook" });
  await form.getByLabel("Address").fill(address);
  await form.getByRole("button", { name: "Make Webhook" }).click();
  await expect(page.getByLabel("Signing Secret")).toHaveValue(/^whsec_/);

  const list = page.getByRole("list", { name: "Webhooks" });
  await list.getByRole("button", { name: "Send Test" }).click();
  await expect.poll(() => got.map(({ type }) => type)).toEqual(["test"]);
  expect(got[0]?.signature).toMatch(/^v1,/);

  // Added and Completed are chosen from the start, so a change of priority says nothing.
  await newProject(page, "Lighthouse");
  await capture(page, "Polish the lens");
  const row = page.locator("li.task", { hasText: "Polish the lens" });
  await row.getByRole("checkbox").click();
  await expect
    .poll(() => got.map(({ type }) => type))
    .toEqual(["test", "task.added", "task.completed"]);

  // Once the program is gone, a test says so.
  await page.getByRole("link", { name: "Integrations" }).click();
  await expect(list).toContainText("Last sent");
  program.closeAllConnections();
  await new Promise((resolve) => program.close(resolve));
  await list.getByRole("button", { name: "Send Test" }).click();
  await expect(page.getByRole("alert")).toContainText("Nothing answered");
  await list.getByRole("button", { name: `Remove ${address}` }).click();
  await list.getByRole("button", { name: `Remove ${address}` }).click();
  await expect(page.getByText("No webhooks yet.")).toBeVisible();
});

/** Send a message through the test mail server, which listens next to Waymark. */
async function email(to: string, subject: string, text: string): Promise<void> {
  const socket = connect(8788, "127.0.0.1");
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

test("UX-40 email becomes a task in the project its address is for", async ({
  page,
}) => {
  await signIn(page);
  await newProject(page, "Quince Grove");
  await page.getByRole("link", { name: "Integrations" }).click();
  const form = page.getByRole("form", { name: "New Address" });
  await form.getByLabel("Add Tasks To").selectOption("Quince Grove");
  await form.getByRole("button", { name: "Make Address" }).click();
  const list = page.getByRole("list", { name: "Addresses" });
  await expect(list).toContainText("Adds to Quince Grove");
  const address = await list.getByRole("link").innerText();

  await email(address, "Fwd: Prune the pear tree p1", "Before the frost.");
  await page.getByRole("button", { name: "Check for Email Now" }).click();
  await expect(page.getByText("Checked for new email")).toBeVisible();
  await page.getByRole("link", { name: "Quince Grove" }).click();
  const row = page.locator("li.task", { hasText: "Prune the pear tree" });
  await expect(row).toContainText("Before the frost.");

  // A removed address adds nothing more.
  await page.getByRole("link", { name: "Integrations" }).click();
  await list.getByRole("button", { name: `Remove ${address}` }).click();
  await list.getByRole("button", { name: `Remove ${address}` }).click();
  await expect(page.getByText("Address removed")).toBeVisible();
  await expect(list).toBeHidden();
});

test("UX-41 lists from another task manager come over in one file", async ({
  page,
  browser,
}) => {
  await signIn(page);
  const { context, guest } = await invite(page, browser, "Hazel");
  await guest.getByRole("button", { name: "Your Data" }).click();
  const dialog = guest.getByRole("dialog", { name: "Your Data" });
  const picker = dialog.getByLabel("File to Import");
  await picker.setInputFiles({
    name: "settings.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(dialog.getByRole("alert")).toContainText("JSON file");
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
  await dialog.getByRole("button", { name: "Close" }).click();
  await guest.getByRole("link", { name: "Greenhouse" }).click();
  const section = guest.getByRole("region", { name: "To Build" });
  await expect(section.locator("li.task")).toHaveCount(3);
  await expect(section).toContainText("Level the ground");
  await context.close();
});

test("UX-50 a refused change is shown until it is dismissed", async ({
  page,
}) => {
  await signIn(page);
  await page.route("**/api/sync/commands?*", async (route) => {
    // The server refuses a date that does not exist.
    const body = (route.request().postData() ?? "").replaceAll(
      '"deadline":null',
      '"deadline":"2026-02-30"',
    );
    await route.continue({ postData: body });
  });
  await capture(page, "Paint the porch");
  const notice = page.getByRole("alert", { name: "Changes Not Kept" });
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
  await signIn(page);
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
  await page.getByRole("button", { name: "Sign Out" }).click();
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  await signIn(page);
});
