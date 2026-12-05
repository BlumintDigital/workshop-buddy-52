import { test, expect } from "@playwright/test";
import { STAFF_NAME } from "./helpers/names";
import { login } from "./helpers/auth";
import { logProjectAtReception } from "./helpers/projects";

// The Workshop board as a control room (simplicity audit B1–B8): a team task nobody has taken
// shows in the "Nobody on it" count and the team's queue tile, the planner gives it to someone
// with Reassign…, can undo it, and the Projects view shows the project's progress.

const STAMP = Date.now();
const TEAM = `E2E Board team ${STAMP}`;
const PROJECT = `E2E board project ${STAMP}`;
const TASK = `Strip and inspect ${STAMP}`;

test.describe.serial("workshop board", () => {
  test("admin sets up a team task with nobody on it", async ({ page }) => {
    await login(page, "ADMIN");
    await page.goto("/admin/teams");
    await page.getByRole("button", { name: "New team" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill(TEAM);
    await dialog.getByRole("button", { name: "Create team" }).click();
    const card = page.locator("div.rounded-lg", { has: page.getByText(TEAM, { exact: true }) }).first();
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.getByRole("combobox", { name: new RegExp(`Add a person to ${TEAM}`) }).click();
    await page.getByRole("option", { name: STAFF_NAME }).click();
    await expect(card.getByText(STAFF_NAME)).toBeVisible({ timeout: 15_000 });

    await logProjectAtReception(page, PROJECT);
    await page.getByRole("button", { name: "Add task" }).click();
    const taskDialog = page.getByRole("dialog");
    await taskDialog.getByLabel("Task", { exact: true }).fill(TASK);
    await taskDialog.getByLabel("Team").click();
    await page.getByRole("option", { name: TEAM }).click();
    await taskDialog.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByRole("button", { name: TASK, exact: true })).toBeVisible({ timeout: 15_000 });
  });

  test("the board counts it, finds it and reassigns it", async ({ page }) => {
    await login(page, "ADMIN");
    await page.goto("/board");
    const counts = page.getByRole("group", { name: "Show only what needs attention" });
    await expect(counts.getByRole("button", { name: /Nobody on it/ })).toBeVisible({ timeout: 20_000 });

    // Search and team are kept in the web address.
    await page.getByPlaceholder("Person, project, client or task").fill(TASK);
    await expect(page).toHaveURL(/q=/);
    await page.getByRole("group", { name: "Teams" }).getByRole("button", { name: new RegExp(TEAM) }).click();
    await expect(page).toHaveURL(/team=/);

    const team = page.getByRole("region", { name: TEAM });
    await team.getByRole("button", { name: /Nobody on it/ }).click();
    const panel = page.getByRole("dialog");
    await expect(panel.getByText(TASK)).toBeVisible();
    await panel.getByRole("button", { name: "Reassign…" }).click();
    await panel.getByRole("button", { name: new RegExp(STAFF_NAME) }).click();
    await expect(page.getByText(`${TASK} → ${STAFF_NAME}`)).toBeVisible({ timeout: 15_000 });

    // Undo puts it back in the team queue.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText(`Moved back: ${TASK}`)).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(team.getByRole("button", { name: /Nobody on it/ })).toBeVisible({ timeout: 15_000 });
  });

  test("the Projects view shows the project's progress", async ({ page }) => {
    await login(page, "ADMIN");
    await page.goto(`/board?view=projects&q=${encodeURIComponent(PROJECT)}`);
    const row = page.getByRole("listitem").filter({ hasText: PROJECT });
    await expect(row.getByText("0 of 1 done")).toBeVisible({ timeout: 20_000 });
    await row.getByRole("button", { expanded: false }).first().click();
    await expect(row.getByText(TASK)).toBeVisible();
    await expect(row.getByText("Nobody", { exact: true })).toBeVisible();
  });

  test("admin deletes the test team", async ({ page }) => {
    await login(page, "ADMIN");
    await page.goto("/admin/teams");
    await page.getByRole("button", { name: `Actions for ${TEAM}` }).click();
    await page.getByRole("menuitem", { name: "Delete team" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete team" }).click();
    await expect(page.getByText(TEAM, { exact: true })).toHaveCount(0, { timeout: 15_000 });
  });
});
