/** @file Waymark inside Home Assistant: in a frame, under a path, and signed in by it. */

import {
  expect,
  test,
  type BrowserContext,
  type FrameLocator,
  type Page,
} from "@playwright/test";

import { Steps } from "./helpers.ts";
import { FakeHomeAssistant } from "./home-assistant.ts";

/** Home Assistant, with Waymark in it. */
class Home {
  /** Where the page around Waymark is. */
  static get url(): string {
    return `http://127.0.0.1:${String(Steps.port(8))}/`;
  }

  /** Where Waymark is with nothing around it. */
  static get full(): RegExp {
    return new RegExp(`^${Home.url}${FakeHomeAssistant.path.slice(1)}/`);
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

  /** Open Waymark's page in Home Assistant, and leave Home Assistant for the full page. */
  static async openFull(page: Page, person: string): Promise<string[]> {
    await page.goto(Home.url);
    const asked = await Home.signIn(page);
    await page.goto(`${Home.url}app/${FakeHomeAssistant.app}`);
    const frame = page.frameLocator("iframe");
    await frame.getByRole("button", { name: person, exact: true }).click();
    await frame.getByRole("button", { name: "Open full page" }).click();
    await expect(page).toHaveURL(Home.full);
    await expect(page.getByRole("textbox", { name: "Add Task" })).toBeVisible();
    // From here on the browser has the page on the device.
    await page.evaluate(async () => navigator.serviceWorker.ready);
    return asked;
  }

  /** End Home Assistant's session, as 15 minutes without a request do. */
  static async sleep(context: BrowserContext): Promise<void> {
    await context.clearCookies({ name: "ingress_session" });
  }

  /** Be signed in to Home Assistant in this browser, which gives new sessions then. */
  static async signIn(page: Page, refresh = "e2e-refresh"): Promise<string[]> {
    const asked: string[] = [];
    await page.evaluate((token) => {
      localStorage.setItem(
        "hassTokens",
        JSON.stringify({
          ["refresh_token"]: token,
          clientId: `${location.origin}/`,
          hassUrl: location.origin,
        }),
      );
    }, refresh);
    await page.routeWebSocket("**/api/websocket", (socket) => {
      socket.onMessage((message) => {
        const text = String(message);
        asked.push(text);
        socket.send(
          text.includes("e2e-access")
            ? '{"type":"auth_ok"}'
            : '{"id":1,"type":"result","result":{"session":"e2e"}}',
        );
      });
      socket.send('{"type":"auth_required"}');
    });
    return asked;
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
  // What asks for a password elsewhere goes on without one.
  await frame
    .getByRole("textbox", { name: "Address" })
    .fill("http://127.0.0.1:9/hook");
  await frame.getByRole("button", { name: "Create Webhook" }).click();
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

test("UX-160 someone added by name finds their account when Home Assistant first brings them", async ({
  page,
  context,
}) => {
  const frame = await Home.open(page);
  await Home.go(page, frame, "#/settings/people");
  for (const name of ["Ottilie", "Wilhelmina"]) {
    await frame.getByRole("button", { name: "Add Someone" }).click();
    await frame.getByRole("textbox", { name: "Name" }).fill(name);
    await page.keyboard.press("Enter");
    await expect(
      frame.getByRole("listitem").filter({ hasText: name }),
    ).toContainText("Not here yet");
  }
  await frame
    .getByRole("button", { name: "Set Home Assistant ID for Wilhelmina" })
    .click();
  await frame
    .getByRole("textbox", { name: "Home Assistant ID of Wilhelmina" })
    .fill("id-minna");
  await page.keyboard.press("Enter");
  await expect(frame.getByText("Wilhelmina is tied to")).toBeVisible();

  for (const [person, name] of [
    ["ottilie", "Ottilie"],
    ["minna", "Wilhelmina"],
  ] as const) {
    await Home.be(context, person);
    const theirs = await Home.open(page);
    await expect(
      theirs.getByRole("button", { name, exact: true }),
    ).toBeVisible();
    await Home.go(page, theirs, "#/settings/people");
    await expect(
      theirs.getByRole("listitem").filter({ hasText: name }),
    ).not.toContainText("Not here yet");
  }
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

test("UX-146 Waymark fills the whole page at Home Assistant's address, and goes on after a pause", async ({
  page,
  context,
}) => {
  await Home.be(context, "tove");
  const asked = await Home.openFull(page, "Tove");
  const line = page.getByRole("textbox", { name: "Add Task" });
  await expect(line).toBeVisible();

  // The session ends while the page is open, with words half typed.
  await line.fill("Paint the fence");
  await Home.sleep(context);
  await line.press("Enter");
  await expect(
    page.getByRole("status").filter({ hasText: "Synced" }),
  ).toBeVisible();
  expect(asked.some((text) => text.includes(FakeHomeAssistant.app))).toBe(true);

  // And while it is closed: a bookmark opens it all the same.
  await Home.sleep(context);
  await page.goto(`${Home.url}${FakeHomeAssistant.path.slice(1)}/#/inbox`);
  await expect(page.getByText("Paint the fence")).toBeVisible();

  // The entry in Home Assistant leads to the full page too, until it is turned off.
  await page.goto(`${Home.url}app/${FakeHomeAssistant.app}`);
  await expect(page).toHaveURL(Home.full);
  await page.getByRole("button", { name: "Tove", exact: true }).click();
  await page.getByRole("button", { name: "Show in Home Assistant" }).click();
  await expect(page).toHaveURL(`${Home.url}app/${FakeHomeAssistant.app}`);
  await expect(
    page.frameLocator("iframe").getByRole("textbox", { name: "Add Task" }),
  ).toBeVisible();
});

test("UX-146 a full page closes when someone signs out of Home Assistant", async ({
  page,
  context,
}) => {
  await Home.be(context, "uma");
  await Home.openFull(page, "Uma");
  const line = page.getByRole("textbox", { name: "Add Task" });
  await line.fill("Hide the present");
  await line.press("Enter");
  await expect(
    page.getByRole("status").filter({ hasText: "Synced" }),
  ).toBeVisible();

  // In another tab; Home Assistant's session goes on without the sign-in.
  const other = await context.newPage();
  await other.goto(Home.url);
  await other.evaluate(() => {
    // As Home Assistant does.
    localStorage.clear();
  });
  await expect(page).toHaveURL(`${Home.url}app/${FakeHomeAssistant.app}`);

  // Once it is up there: a sign-in while it starts has it go to the full page again.
  await expect(
    page.frameLocator("iframe").getByRole("textbox", { name: "Add Task" }),
  ).toBeVisible();

  // Whoever signs in next gets a session of their own, not what was left.
  await Home.be(context, "vik");
  await Home.signIn(page, "another-refresh");
  await page.goto(`${Home.url}${FakeHomeAssistant.path.slice(1)}/#/inbox`);
  await expect(
    page.getByRole("button", { name: "Vik", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Hide the present")).toHaveCount(0);
});

test("UX-147 the full page can be installed as an app, and one link leads there from a phone", async ({
  page,
  context,
}) => {
  await Home.be(context, "wim");
  await page.goto(Home.url);
  // Without a sign-in that Home Assistant keeps, the item says what is missing, on a phone too.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${Home.url}app/${FakeHomeAssistant.app}?waymark-full-page`);
  const frame = page.frameLocator("iframe");
  await frame.getByRole("button", { name: "Menu", exact: true }).click();
  await frame.getByRole("button", { name: "Wim", exact: true }).click();
  await frame.getByRole("button", { name: "Open full page" }).click();
  // Nothing may be over it.
  await frame.getByText("Keep me logged in").click({ trial: true });

  await Home.signIn(page);
  await page.goto(`${Home.url}app/${FakeHomeAssistant.app}?waymark-full-page`);
  await expect(page).toHaveURL(Home.full);
  await page.evaluate(async () => navigator.serviceWorker.ready);

  const browser = await context.newCDPSession(page);
  const { url, errors } = await browser.send("Page.getAppManifest");
  expect(url).toBe(
    `${Home.url}${FakeHomeAssistant.path.slice(1)}/manifest.webmanifest`,
  );
  expect(errors).toStrictEqual([]);
  const { installabilityErrors } = await browser.send(
    "Page.getInstallabilityErrors",
  );
  // A test's browser window keeps nothing, which is all that is in the way.
  expect(
    installabilityErrors.filter(({ errorId }) => errorId !== "in-incognito"),
  ).toStrictEqual([]);
});

test("UX-149 a token made in Home Assistant opens Waymark's API at a port of its own, and nothing else", async ({
  context,
  page,
  request,
}) => {
  await Home.be(context, "ada");
  const frame = await Home.open(page);
  await Home.go(page, frame, "#/settings/integrations");
  await expect(frame.getByText("A token opens Waymark only")).toBeVisible();
  const form = frame.getByRole("form", { name: "New Token" });
  await form.getByLabel("Name").fill("Agent");
  await form.getByRole("button", { name: "Create Token" }).click();
  const secret = frame.getByRole("textbox", { name: "New Token" });
  await expect(secret).toHaveValue(/^waymark_/);
  const token = await secret.inputValue();
  // What to run names the port, and leaves the token out.
  const setup = frame.getByRole("region", { name: "Set Up an Agent" });
  await expect(setup.getByRole("group", { name: "Sign In" })).toContainText(
    "--base-url https://127.0.0.1:29296/api/v1 auth login",
  );
  // The certificate to say yes to is shown, for comparing.
  await expect(setup.getByRole("group", { name: "Sign In" })).toContainText(
    /(?:[\dA-F]{2}:){31}[\dA-F]{2}/,
  );
  await expect(setup).not.toContainText(token);

  const api = `https://127.0.0.1:${String(Steps.port(9))}`;
  const headers = { authorization: `Bearer ${token}` };
  const user = await request.get(`${api}/api/v1/user`, { headers });
  expect(await user.json()).toMatchObject({ name: "Ada" });
  const added = await request.post(`${api}/api/v1/tasks`, {
    headers,
    data: { title: "Not with a token that only reads" },
  });
  expect(added.status()).toBe(403);
  const pretending = await request.get(`${api}/api/session`, {
    headers: { "x-remote-user-id": "id-ada" },
  });
  expect(pretending.status()).toBe(404);
  expect((await request.get(`${api}/api/v1/user`)).status()).toBe(401);
});

test("UX-191 a frame that is not shown does not say it is offline", async ({
  page,
  context,
}) => {
  await Home.be(context, "mika");
  const frame = await Home.open(page);
  const show = async (display: string): Promise<void> => {
    await page.locator("iframe").evaluate((element, to) => {
      element.style.setProperty("display", to);
    }, display);
  };
  const miss = async (): Promise<void> => {
    const missed = page.waitForEvent("requestfailed");
    await frame.locator("body").evaluate(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await missed;
  };
  await show("none");
  await page.route("**/api/sync/**", async (route) => route.abort());
  await miss();
  // It tries again by itself, after longer and longer.
  for (let tries = 0; tries < 3; tries += 1) {
    await page.waitForEvent("requestfailed");
  }
  await page.unroute("**/api/sync/**");
  await show("block");
  await expect(frame.getByText("Offline", { exact: true })).toHaveCount(0);

  // Shown, and without an answer for some seconds, it says so.
  await page.route("**/api/sync/**", async (route) => route.abort());
  await frame.locator("main").click({ position: { x: 5, y: 5 } });
  await miss();
  await expect(frame.getByText("Offline", { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await page.unroute("**/api/sync/**");
});
