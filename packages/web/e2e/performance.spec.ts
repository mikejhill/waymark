/**
 * @file Speed tests: what the app may weigh, and how long it may take with thousands of tasks.
 * Budgets sit well above what a laptop needs, so a slow machine passes and a slip in kind fails.
 */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { expect, test, type Page } from "@playwright/test";

import { Steps, Accounts } from "./helpers.ts";

/** How many tasks the long project holds. */
const TASKS = 2_000;

const LONG_PROJECT = "Long Trail";

/** Milliseconds each step may take; each is run a few times and judged by the middle one. */
const BUDGET_MS = {
  typing: 100,
  pointing: 100,
  completing: 400,
  palette: 300,
  switching: 1_000,
  opening: 5_000,
  changes: 1_500,
} as const;

/** Compressed kilobytes a first visit may load. */
const BUDGET_KB = { script: 195, styles: 13, fonts: 90 } as const;

test.describe.configure({ mode: "serial" });

/** Times what a person waits for. */
class Stopwatch {
  /** Check a step against its budget, and note the figure in the report. */
  static withinBudget(
    step: keyof typeof BUDGET_MS,
    times: readonly number[],
  ): void {
    const taken = Stopwatch.#median(times);
    test.info().annotations.push({
      type: "timing",
      description: `${step}: ${taken.toFixed(0)} ms of ${String(BUDGET_MS[step])} ms`,
    });
    expect(taken, `${step}, in milliseconds`).toBeLessThan(BUDGET_MS[step]);
  }

  /**
   * Do something in the page and time it until the result has been drawn: the event, the work
   * it starts, and the next frame, without the test runner's own delays.
   */
  static async untilDrawn(
    page: Page,
    selector: string,
    act: "click" | "type",
    text = "",
  ): Promise<number> {
    return page.evaluate(
      async ([target, kind, typed]) => {
        const element = document.querySelector<HTMLElement>(target);
        if (element === null) {
          throw new Error(`Nothing matches ${target}`);
        }
        const start = performance.now();
        if (kind === "click") {
          element.click();
        } else {
          // As the browser does it: the value first, then the event React listens for.
          Object.getOwnPropertyDescriptor(
            element instanceof HTMLTextAreaElement
              ? HTMLTextAreaElement.prototype
              : HTMLInputElement.prototype,
            "value",
          )?.set?.call(element, typed);
          element.dispatchEvent(new InputEvent("input", { bubbles: true }));
        }
        await new Promise((resolve) => {
          requestAnimationFrame(() => {
            setTimeout(resolve, 0);
          });
        });
        return performance.now() - start;
      },
      [selector, act, text] as const,
    );
  }

  /** Move the mouse to a row, and time it until that row is drawn as the selected one. */
  static async untilSelected(page: Page, index: number): Promise<number> {
    return page.evaluate(async (at) => {
      const row = document.querySelectorAll(".view li.task")[at];
      if (row === undefined) {
        throw new Error("There is no such row");
      }
      const start = performance.now();
      row.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerType: "mouse",
          clientX: 300 + at,
          clientY: 200 + at,
        }),
      );
      do {
        await new Promise((resolve) => {
          requestAnimationFrame(resolve);
        });
      } while (!row.classList.contains("selected"));
      return performance.now() - start;
    }, index);
  }

  /** Run a step a few times. */
  static async repeat(
    count: number,
    step: (index: number) => Promise<number>,
  ): Promise<readonly number[]> {
    const taken: number[] = [];
    for (let index = 0; index < count; index += 1) {
      taken.push(await step(index));
    }
    return taken;
  }

  /** The middle of some timings, which one slow run does not move. */
  static #median(times: readonly number[]): number {
    return [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)] ?? 0;
  }
}

test("UX-46 the app stays light to load", async () => {
  const dist = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../dist",
  );
  const assets = path.join(dist, "assets");
  // Screens opened now and then come when the browser has time, after the app is up.
  const page = await readFile(path.join(dist, "index.html"), "utf8");
  const later = [
    ...page.matchAll(/rel="prefetch" href="\/assets\/([^"]+)"/g),
  ].map(([, name]) => name);
  expect(later.length).toBeGreaterThan(0);
  const names = (await readdir(assets)).filter((name) => !later.includes(name));
  // What works without a connection is what the page names, and that includes every font.
  for (const font of (await readdir(assets)).filter((name) =>
    name.endsWith(".woff2"),
  )) {
    expect(page).toContain(font);
  }
  const kilobytes = async (
    wanted: (name: string) => boolean,
  ): Promise<number> => {
    const files = await Promise.all(
      names
        .filter(wanted)
        .map(async (name) => readFile(path.join(assets, name))),
    );
    return files.reduce((sum, file) => sum + gzipSync(file).length, 0) / 1024;
  };
  expect(await kilobytes((name) => name.endsWith(".js"))).toBeLessThan(
    BUDGET_KB.script,
  );
  expect(await kilobytes((name) => name.endsWith(".css"))).toBeLessThan(
    BUDGET_KB.styles,
  );
  expect(await kilobytes((name) => name.endsWith(".woff2"))).toBeLessThan(
    BUDGET_KB.fonts,
  );
});

test("UX-47 thousands of tasks do not slow it down", async ({ page }) => {
  test.setTimeout(240_000);
  await Accounts.signIn(page);
  await Steps.newProject(page, LONG_PROJECT);
  const rows = Array.from(
    { length: TASKS },
    (_, index) =>
      `task,Step ${String(index + 1)} of the long trail,${index % 4 === 0 ? "2031-05-09" : ""}`,
  );
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByLabel("Import CSV").setInputFiles({
    name: "long.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(["Type,Title,Date", ...rows].join("\n")),
  });
  const tasks = page.locator(".view li.task");
  await expect(tasks).toHaveCount(TASKS, { timeout: 60_000 });
  await Steps.synced(page);

  // Opening the app with everything in it, as after closing the browser.
  const address = page.url();
  const opening = await Stopwatch.repeat(3, async () => {
    const start = Date.now();
    await page.goto("about:blank");
    await page.goto(address);
    await expect(tasks).toHaveCount(TASKS, { timeout: 60_000 });
    return Date.now() - start;
  });
  Stopwatch.withinBudget("opening", opening);
  await Steps.synced(page);

  const line = ".view .capture-input";
  Stopwatch.withinBudget(
    "typing",
    await Stopwatch.repeat(7, async (index) =>
      Stopwatch.untilDrawn(page, line, "type", "a step on".slice(0, index + 2)),
    ),
  );
  await page.getByRole("textbox", { name: "Add Task" }).fill("");

  Stopwatch.withinBudget(
    "pointing",
    await Stopwatch.repeat(7, async (index) =>
      Stopwatch.untilSelected(page, index),
    ),
  );

  Stopwatch.withinBudget(
    "completing",
    await Stopwatch.repeat(5, async () =>
      Stopwatch.untilDrawn(
        page,
        ".view li.task .check[aria-checked='false']",
        "click",
      ),
    ),
  );
  await expect(tasks).toHaveCount(TASKS - 5);
  await Steps.synced(page);

  Stopwatch.withinBudget(
    "palette",
    await Stopwatch.repeat(3, async () => {
      const taken = await Stopwatch.untilDrawn(
        page,
        ".sidebar .search",
        "click",
      );
      await expect(page.locator(".palette")).toBeVisible();
      await page.keyboard.press("Escape");
      return taken;
    }),
  );

  Stopwatch.withinBudget(
    "switching",
    await Stopwatch.repeat(3, async () => {
      await page.getByRole("link", { name: /^Today/ }).click();
      await expect(
        page.getByRole("heading", { level: 1, name: "Today" }),
      ).toBeVisible();
      const taken = await Stopwatch.untilDrawn(
        page,
        `.sidebar a[href="${new URL(address).hash}"]`,
        "click",
      );
      await expect(tasks).toHaveCount(TASKS - 5);
      return taken;
    }),
  );

  // Everything the server holds for this account, as a new device would ask for it.
  Stopwatch.withinBudget(
    "changes",
    await Stopwatch.repeat(3, async () =>
      page.evaluate(async () => {
        const start = performance.now();
        const answer = await fetch("/api/sync/changes?since=0");
        await answer.json();
        return performance.now() - start;
      }),
    ),
  );

  await Steps.capture(page, "One more step");
  await expect(tasks).toHaveCount(TASKS - 4);
  await Steps.synced(page);
  await Steps.pressMore(page, "Delete project");
  await Steps.confirmDelete(page);
  await Steps.synced(page);
});
