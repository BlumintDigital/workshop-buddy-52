import { test, expect, type Page } from "@playwright/test";
import { CLIENT_NAME, STAFF_NAME } from "./helpers/names";
import { account, login, mfaSecretFor } from "./helpers/auth";
import { totp } from "./helpers/totp";
import { pickCalendarDay } from "./helpers/calendar";
import { apiAsUser, openProjectAsAdmin, projectIdFromUrl } from "./helpers/projects";

// A callout from booking to sign-off: the admin makes Demo Staff a field worker and
// books a visit for today; the field worker sees it in My callouts, times the visit and
// gets the customer's signature; the project closes with a draft invoice and never
// reaches Shipping. The office moves the visit first, and the field worker sees the new
// time; the client's portal reads "Signed off", not "Shipped". Demo Staff is put back to
// plain technician (staff) at the end.
const CALLOUT = `E2E callout ${Date.now()}`;
let projectId = "";

async function setDemoStaffRole(page: Page, role: "Field worker" | "Technician") {
  await page.goto("/people");
  await page.getByRole("button", { name: `Actions for ${STAFF_NAME}` }).first().click();
  const item = page.getByRole("menuitem", { name: role, exact: true });
  if (await item.isDisabled()) return page.keyboard.press("Escape");
  await item.click();
  await expect(page.getByText("Role updated")).toBeVisible({ timeout: 15_000 });
}

/** As login("STAFF"), but a field worker lands on My callouts, not a dashboard. */
async function loginFieldWorker(page: Page) {
  const { email, password } = account("STAFF");
  await page.goto("/auth");
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(password);
  await page.getByRole("button", { name: "Sign In" }).click();
  const secret = mfaSecretFor(email);
  if (secret) {
    const otpInput = page.locator("input[data-input-otp]");
    await expect(otpInput).toBeVisible({ timeout: 20_000 });
    await otpInput.fill(totp(secret));
    await page.getByRole("button", { name: "Verify", exact: true }).click();
  }
  await expect(page).toHaveURL(/\/staff\/callouts/, { timeout: 20_000 });
}

test.describe.serial("field callouts", () => {
  test.afterAll(async ({ browser }) => {
    const page = await browser.newPage();
    await login(page, "ADMIN");
    await setDemoStaffRole(page, "Technician");
    await page.close();
  });

  test("an admin makes Demo Staff a field worker and books a callout", async ({ page }) => {
    await login(page, "ADMIN");
    await setDemoStaffRole(page, "Field worker");

    await page.goto("/reception");
    await page.getByRole("button", { name: "New callout" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("What's the job?").fill(CALLOUT);
    await dialog.getByLabel("Customer", { exact: true }).click();
    await page.getByRole("option", { name: CLIENT_NAME }).first().click();
    await dialog.getByLabel("Phone on the day").fill("07700 900123");
    await dialog.getByLabel("Site address").fill("1 High Street, Leeds LS1 1AA");
    await dialog.getByRole("button", { name: "Select date" }).click();
    await pickCalendarDay(page, new Date());
    await dialog.getByLabel("From", { exact: true }).fill("09:00");
    await dialog.getByLabel("To", { exact: true }).fill("17:00");
    await dialog.getByRole("checkbox", { name: STAFF_NAME }).click();
    await dialog.getByRole("radio", { name: /^Fixed price/ }).click();
    await dialog.getByLabel("Fixed price, before tax").fill("150");
    await dialog.getByRole("button", { name: "Book callout" }).click();

    await expect(page).toHaveURL(/\/projects\//, { timeout: 20_000 });
    await expect(page.getByRole("heading", { name: CALLOUT, level: 1 })).toBeVisible();
    projectId = projectIdFromUrl(page);
    await expect(page.getByText(STAFF_NAME).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Open in Maps" })).toHaveAttribute("href", /google\.com\/maps\/search\/\?api=1&query=1%20High%20Street/);
  });

  test("the office moves the visit from the project page", async ({ page }) => {
    await login(page, "ADMIN");
    await openProjectAsAdmin(page, CALLOUT);
    await page.getByRole("button", { name: "Change visit" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("checkbox", { name: STAFF_NAME })).toBeChecked();
    await dialog.getByLabel("From", { exact: true }).fill("08:00");
    await dialog.getByLabel("To", { exact: true }).fill("16:00");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Visit changed. The client and field workers have been told.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/08:00–16:00/).first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /^More .*activity/ }).click();
    await expect(page.getByText("Visit moved").first()).toBeVisible();
  });

  test("the field worker sees it in My callouts, times the visit and gets it signed", async ({ page }) => {
    await loginFieldWorker(page);
    // A field worker's home is My callouts, and the rest of the business is out of reach.
    await page.goto("/staff/projects");
    await expect(page).toHaveURL(/\/staff\/callouts/, { timeout: 20_000 });

    const card = page.getByRole("article").filter({ hasText: CALLOUT });
    await expect(card).toBeVisible({ timeout: 20_000 });
    // The new time from the office, not the one it was booked for.
    await expect(card).toContainText("08:00–16:00");
    await expect(card.getByRole("link", { name: /^Call / })).toHaveAttribute("href", "tel:07700900123");
    await card.getByRole("button", { name: "On my way" }).click();
    await expect(page.getByText(/^(Noted on the project|The customer has been told)/)).toBeVisible({ timeout: 15_000 });

    const inHand = page.getByRole("region", { name: "Task in hand" });
    await expect(inHand.getByText(CALLOUT)).toBeVisible();
    await inHand.getByRole("button", { name: "Start" }).click();
    await expect(page.getByText(/^Started:/)).toBeVisible({ timeout: 15_000 });
    await inHand.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByText(/^Paused\./)).toBeVisible({ timeout: 15_000 });

    await card.getByRole("button", { name: "Sign off on site" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Customer name").fill("E2E Signer");
    const pad = dialog.getByRole("img", { name: "Customer signature" });
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 80, box.y + 20, { steps: 5 });
    await page.mouse.move(box.x + 160, box.y + box.height - 20, { steps: 5 });
    await page.mouse.up();
    await dialog.getByLabel("Note (optional)").fill("E2E: all working");
    // The invoice email goes through send-email's fixed invoice_sent mode, which lets the crew
    // send it (no 403). The test stack has no mail provider, so it can't actually deliver.
    const invoiceEmail = page.waitForResponse((r) => r.url().includes("/functions/v1/send-email") && (r.request().postData() ?? "").includes("invoice_sent"), { timeout: 30_000 });
    await dialog.getByRole("button", { name: "Sign off", exact: true }).click();
    expect((await invoiceEmail).status()).not.toBe(403);
    // The test workshop asks for payment before hand-over (Warn): signed, then a reason closes it.
    await expect(dialog.getByRole("heading", { name: "Finish sign-off" })).toBeVisible({ timeout: 15_000 });
    // The client is told about the invoice sent at sign-off, as Send to client does.
    await expect(page.getByText(/^Invoice INV-\S+ sent\. Client notified via in-app/)).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByRole("alert")).toContainText("hasn't been paid for yet");
    // The invoice was sent at sign-off, so what's owed shows straight away.
    await expect(dialog.getByRole("alert")).toContainText("Invoiced, not paid");
    await expect(dialog.getByRole("alert")).toContainText("still owed");
    await expect(dialog.getByRole("button", { name: "Finish", exact: true })).toBeDisabled();
    await dialog.getByLabel("Why is it closed before payment?").fill("E2E: customer pays by bank transfer");
    await dialog.getByRole("button", { name: "Finish", exact: true }).click();
    await expect(page.getByText(/^Signed off\. The invoice is ready/)).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText("Signed off")).toBeVisible({ timeout: 15_000 });
  });

  test("the project shows the sign-off, its invoice was sent at sign-off, and it never reaches Shipping", async ({ page }) => {
    await login(page, "ADMIN");
    await openProjectAsAdmin(page, CALLOUT);
    await expect(page.getByText("Signed off by E2E Signer")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("img", { name: "Signature of E2E Signer" })).toBeVisible();
    await page.getByRole("button", { name: /^More .*activity/ }).click();
    await expect(page.getByText("Signed off on site by E2E Signer")).toBeVisible();
    await expect(page.getByText("On the way to the site")).toBeVisible();
    await expect(page.getByText("Visit booked")).toBeVisible();

    // A portal client's invoice is sent at sign-off, with a due date and a line in its history.
    const invoices = await (await apiAsUser(page, "GET", `invoices?job_id=eq.${projectId}&select=id,status,subtotal,due_date`)).json();
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ status: "sent", subtotal: 150 });
    expect(invoices[0].due_date).toBeTruthy();
    const history = await (await apiAsUser(page, "GET", `invoice_events?invoice_id=eq.${invoices[0].id}&select=to_status,reason`)).json();
    expect(history).toEqual([{ to_status: "sent", reason: "Sent at callout sign-off" }]);
    const shipments = await (await apiAsUser(page, "GET", `shipments?job_id=eq.${projectId}&select=id`)).json();
    expect(shipments).toEqual([]);

    await page.goto("/shipping");
    await expect(page.locator("main h1").first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2_000);
    await expect(page.getByText(CALLOUT)).toHaveCount(0);
  });

  test("the client's portal shows the callout as signed off, not shipped", async ({ page }) => {
    await login(page, "CLIENT");
    await page.goto(`/projects/${projectId}`);
    const progress = page.getByRole("list", { name: "Project progress" });
    await expect(progress).toBeVisible({ timeout: 20_000 });
    await expect(progress).toContainText("Signed off");
    await expect(progress).not.toContainText("Shipped");
  });
});
