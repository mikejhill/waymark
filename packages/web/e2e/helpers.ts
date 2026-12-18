/** @file Shared steps for end-to-end tests: one account, signed in per test. */

import { expect, type Page } from "@playwright/test";

/** The test account; created by the first test that needs it on the fresh server. */
export const ACCOUNT = { name: "e2e", password: "e2e-password-123" } as const;

/** Wait until every change has reached the server. */
export async function synced(page: Page): Promise<void> {
  await expect(
    page.getByRole("status").filter({ hasText: "Synced" }),
  ).toBeVisible();
}

/** Create the account on a fresh server, or sign in to it, and wait for the workspace. */
export async function signIn(page: Page): Promise<void> {
  await page.goto("/#/inbox");
  await page.getByLabel("Name").fill(ACCOUNT.name);
  await page.getByLabel("Password").fill(ACCOUNT.password);
  await page
    .getByRole("button", { name: /^(Create Account|Sign In)$/ })
    .click();
  await synced(page);
}

/** Add a task through the capture line. */
export async function capture(page: Page, line: string): Promise<void> {
  const input = page.getByRole("textbox", { name: "Add Task" });
  await input.fill(line);
  await input.press("Enter");
  await expect(input).toHaveValue("");
}

/** Leave any text field so the keyboard map receives keys. */
export async function blur(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
}
