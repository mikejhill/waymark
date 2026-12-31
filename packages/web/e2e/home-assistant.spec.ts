/** @file Waymark inside Home Assistant: in a frame, under a path, and signed in by it. */

import {
  expect,
  test,
  type BrowserContext,
  type FrameLocator,
  type Page,
} from "@playwright/test";

import { Steps } from "./helpers.ts";

/** Home Assistant, with Waymark in it. */
class Home {
  /** Where the page around Waymark is. */
  static get url(): string {
    return `http://127.0.0.1:${String(Steps.port(8))}/`;
  }

  /** Be signed in to Home Assistant as someone. */
  static async be(context: BrowserContext, person: string): Promise<void> {
    await context.addCookies([
      { name: "ha_user", value: person, url: Home.url },
    ]);
  }

  /** Open Home Assistant's page, and give the frame Waymark is in. */
  static async open(page: Page): Promise<FrameLocator> {
    await page.goto(Home.url);
    const frame = page.frameLocator("iframe");
    await expect(
      frame.getByRole("textbox", { name: "Add Task" }),
    ).toBeVisible();
    return frame;
  }

  /** Open a page of Waymark's in the frame. */
  static async go(
    page: Page,
    frame: FrameLocator,
    hash: string,
  ): Promise<void> {
    await frame.locator("body").evaluate((_body, to) => {
      window.location.hash = to;
    }, hash);
    await expect(page).toHaveURL(Home.url);
  }
}

test("UX-144 Waymark opens inside Home Assistant without a sign-in of its own", async ({
  page,
}) => {
  const lost: string[] = [];
  page.on("response", (response) => {
    if (response.status() >= 400) {
      lost.push(`${String(response.status())} ${response.url()}`);
    }
  });
  await page.goto(Home.url);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js");
  });
  const frame = await Home.open(page);

  // Every settings page finds its files and the server under Home Assistant's path.
  await Home.go(page, frame, "#/settings/general");
  await expect(
    frame.getByText("Signed in as Mika through Home Assistant"),
  ).toBeVisible();
  await expect(frame.getByRole("button", { name: "Sign Out" })).toHaveCount(0);
  await frame.getByRole("button", { name: "Mika", exact: true }).click();
  await expect(
    frame.getByRole("button", { name: "Keyboard shortcuts" }),
  ).toBeVisible();
  await expect(frame.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await Home.go(page, frame, "#/settings/security");
  await expect(frame.getByText("Account created")).toBeVisible();
  await expect(frame.getByText("Change Password")).toHaveCount(0);
  await Home.go(page, frame, "#/settings/people");
  await expect(frame.getByText("Everyone who can sign in")).toBeVisible();
  await Home.go(page, frame, "#/settings/notifications");
  await expect(
    frame.getByText("Home Assistant can send reminders"),
  ).toBeVisible();
  await Home.go(page, frame, "#/settings/integrations");
  await expect(frame.getByText("API Tokens")).toHaveCount(0);
  // What asks for a password elsewhere goes on without one.
  await frame
    .getByRole("textbox", { name: "Address" })
    .fill("http://127.0.0.1:9/hook");
  await frame.getByRole("button", { name: "Make Webhook" }).click();
  await expect(
    frame.getByRole("list", { name: "Webhooks" }).getByRole("listitem"),
  ).toHaveCount(1);
  expect(lost).toEqual([]);

  // Home Assistant's own worker is the only one, and is as it was.
  const workers = await page.evaluate(async () =>
    (await navigator.serviceWorker.getRegistrations()).map(
      ({ scope }) => new URL(scope).pathname,
    ),
  );
  expect(workers).toEqual(["/"]);
});

test("UX-145 each Home Assistant user has tasks of their own, on one browser too", async ({
  page,
  context,
}) => {
  await Home.be(context, "noor");
  let frame = await Home.open(page);
  await Home.go(page, frame, "#/inbox");
  const line = frame.getByRole("textbox", { name: "Add Task" });
  await line.fill("Water the ferns");
  await line.press("Enter");
  await expect(frame.getByText("Water the ferns")).toBeVisible();
  await expect(
    frame.getByRole("status").filter({ hasText: "Synced" }),
  ).toBeVisible();

  await Home.be(context, "ezra");
  frame = await Home.open(page);
  await Home.go(page, frame, "#/settings/general");
  await expect(frame.getByText("Signed in as Ezra")).toBeVisible();
  await Home.go(page, frame, "#/inbox");
  await expect(frame.getByText("Water the ferns")).toHaveCount(0);

  await Home.be(context, "noor");
  frame = await Home.open(page);
  await Home.go(page, frame, "#/inbox");
  await expect(frame.getByText("Water the ferns")).toBeVisible();
});

test("UX-145 nothing of one Home Assistant user is shown to the next, whatever happens in between", async ({
  page,
  context,
}) => {
  await Home.be(context, "omar");
  let frame = await Home.open(page);
  await Home.go(page, frame, "#/inbox");
  const line = frame.getByRole("textbox", { name: "Add Task" });
  await line.fill("Order the cake");
  await line.press("Enter");
  await expect(
    frame.getByRole("status").filter({ hasText: "Synced" }),
  ).toBeVisible();
  await line.fill("Half a thought");

  // Someone else signs in while the page is open, just as the server cannot say who.
  let asked = 0;
  await page.route("**/api/session", async (route) => {
    asked++;
    await route.fulfill({ status: 502, body: "" });
  });
  const sync = async (): Promise<void> =>
    frame.locator("body").evaluate(() => {
      window.dispatchEvent(new Event("focus"));
    });
  await Home.be(context, "ines");
  await sync();
  await expect(frame.getByText("Asking Home Assistant who")).toBeVisible();
  await expect(frame.getByText("Order the cake")).toBeHidden();
  await expect(line).toBeHidden();
  // Nor do keys reach what is hidden: this one would open the window to add a task.
  await frame.locator("body").press("q");
  // It asks again now and then, not all the time.
  await sync();
  await sync();
  expect(asked).toBeLessThan(3);
  // Back as the first, they find what they were typing.
  await Home.be(context, "omar");
  await page.unroute("**/api/session");
  await expect(line).toHaveValue("Half a thought", { timeout: 10_000 });
  await expect(line).toBeVisible();
  await expect(frame.getByRole("dialog")).toHaveCount(0);

  // The other one again, and now the server does say so.
  await Home.be(context, "ines");
  await sync();
  await expect(
    frame.getByRole("button", { name: "Ines", exact: true }),
  ).toBeVisible();
  await expect(frame.getByText("Order the cake")).toHaveCount(0);
  await expect(line).toHaveValue("");

  // The server cannot say who is there now, so nobody's tasks are shown.
  await Home.be(context, "omar");
  await page.route("**/api/session", async (route) =>
    route.fulfill({ status: 502, body: "" }),
  );
  await page.goto(Home.url);
  frame = page.frameLocator("iframe");
  await expect(
    frame.getByRole("heading", { name: "Can't Reach Waymark" }),
  ).toBeVisible();
  await page.unroute("**/api/session");
  await frame.getByRole("button", { name: "Try Again" }).click();
  await expect(
    frame.getByRole("button", { name: "Omar", exact: true }),
  ).toBeVisible();
});
