import { test, expect } from "@playwright/test";
import { CLIENT_NAME, STAFF_NAME } from "./helpers/names";
import { account, login } from "./helpers/auth";
import { logProjectAtReception } from "./helpers/projects";

// Staff can't read other people's profiles, but a project page still names its client and
// project lead for anyone who can see the project.
const STAMP = Date.now();
const PROJECT = `E2E people project ${STAMP}`;
const TASK = `Strip down ${STAMP}`;
// Its own team, so it doesn't rely on a team that only the local test data has.
const TEAM = `E2E Floor ${STAMP}`;
let projectUrl = "";

test.describe.serial("people on a project page", () => {
  test("admin creates a team with the technician in it", async ({ page }) => {
    await login(page, "ADMIN");
    await page.goto("/people?tab=teams");
    // An empty Teams page shows a second "New team" button in its empty state.
    await page.getByRole("button", { name: "New team" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill(TEAM);
    await dialog.getByRole("button", { name: "Create team" }).click();
    const card = page.locator("[data-card]", { has: page.getByText(TEAM, { exact: true }) }).first();
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.getByRole("combobox", { name: new RegExp(`Add a person to ${TEAM}`) }).click();
    await page.getByRole("option", { name: STAFF_NAME }).click();
    await expect(card.getByText(STAFF_NAME)).toBeVisible({ timeout: 15_000 });
  });

  test("admin logs a project for Demo Client and gives the technician's team a task", async ({ page }) => {
    await login(page, "ADMIN");
    await logProjectAtReception(page, PROJECT, { client: CLIENT_NAME });
    projectUrl = page.url();
    await page.getByRole("button", { name: "Add task" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Task", { exact: true }).fill(TASK);
    await dialog.getByLabel("Team").click();
    await page.getByRole("option", { name: TEAM }).click();
    await dialog.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByRole("button", { name: TASK, exact: true })).toBeVisible({ timeout: 15_000 });
  });

  test("the technician sees the client's name and contact details", async ({ page }) => {
    await login(page, "STAFF");
    await page.goto(projectUrl);
    await expect(page.getByRole("heading", { name: PROJECT, level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("project-client")).toContainText(CLIENT_NAME);
    await expect(page.getByRole("link", { name: account("CLIENT").email })).toBeVisible();
  });

  test("admin makes the technician project lead", async ({ page }) => {
    await login(page, "ADMIN");
    await page.goto(projectUrl);
    await expect(page.getByRole("heading", { name: PROJECT, level: 1 })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Project lead").click();
    await page.getByRole("option", { name: STAFF_NAME }).click();
    await dialog.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Project updated")).toBeVisible();
    // The new lead shows straight away, without reloading the page.
    await expect(page.getByTestId("project-lead")).toHaveText(STAFF_NAME);
  });

  test("the technician sees themselves as project lead", async ({ page }) => {
    await login(page, "STAFF");
    await page.goto(projectUrl);
    await expect(page.getByTestId("project-lead")).toHaveText(STAFF_NAME, { timeout: 20_000 });
    await expect(page.getByTestId("project-client")).toContainText(CLIENT_NAME);
  });

  test("admin deletes the test team", async ({ page }) => {
    await login(page, "ADMIN");
    await page.goto("/people?tab=teams");
    await page.getByRole("button", { name: `Actions for ${TEAM}` }).click();
    await page.getByRole("menuitem", { name: "Delete team" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete team" }).click();
    await expect(page.getByText(TEAM, { exact: true })).toHaveCount(0, { timeout: 15_000 });
  });
});
