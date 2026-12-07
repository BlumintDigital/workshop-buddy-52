import { test, expect } from "@playwright/test";
import { CLIENT_NAME, STAFF_NAME } from "./helpers/names";
import { login } from "./helpers/auth";
import { logProjectAtReception } from "./helpers/projects";

const JOB_TITLE = `E2E manager job ${Date.now()}`;

test.describe("manager role", () => {
  test("manager signs in with 2FA and reaches the manager dashboard", async ({ page }) => {
    await login(page, "MANAGER");
    await expect(page).toHaveURL(/\/manager\/dashboard/);
    await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Waiting on you", exact: true })).toBeVisible();
  });

  test("manager sees the People page (their old Staff page redirects there)", async ({ page }) => {
    await login(page, "MANAGER");
    await page.goto("/manager/staff");
    await expect(page).toHaveURL(/\/people$/);
    await expect(page.getByRole("heading", { name: "People", level: 1 })).toBeVisible();
    // Requires the "Managers can view all profiles" RLS policy (restored
    // 2026-07-02) — without it every name renders as "Unknown".
    await expect(page.getByText(STAFF_NAME)).toBeVisible({ timeout: 15_000 });
  });

  test("manager logs a project at reception for the demo client", async ({ page }) => {
    await login(page, "MANAGER");
    await logProjectAtReception(page, JOB_TITLE, { client: CLIENT_NAME });
    await expect(page.getByText(/EDL-\d{6}-\d{3}/).first()).toBeVisible();
  });

  test("manager cannot open admin-only pages", async ({ page }) => {
    await login(page, "MANAGER");
    await page.goto("/admin/settings");
    await expect(page).toHaveURL(/\/manager\/dashboard/, { timeout: 15_000 });
  });
});
