import { test as teardown, expect } from "@playwright/test";
import { login } from "./helpers/auth";
import { e2eTarget } from "./helpers/env";

/**
 * Deletes the "E2E …" records this run created on staging, through the app's API as the admin,
 * so test data doesn't pile up there. Only rows created since this run began are touched.
 * The local test database is disposable and may be shared by parallel runs, so it's left alone.
 * Left behind: sent invoices (and their projects), client requests and delivered purchase orders,
 * which the app doesn't let an admin delete.
 */
teardown("delete this run's E2E records", async ({ page }) => {
  teardown.skip(e2eTarget() !== "staging", "only staging is cleaned up");
  teardown.setTimeout(300_000);
  const since = encodeURIComponent(process.env.E2E_RUN_START!);
  await login(page, "ADMIN");
  const token = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("sb-") && k.endsWith("-auth-token"));
    return JSON.parse(localStorage.getItem(key!)!).access_token;
  });
  const headers = { apikey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, Authorization: `Bearer ${token}` };
  const rest = `${process.env.VITE_SUPABASE_URL}/rest/v1`;
  const rows = async (table: string, column: string): Promise<{ id: string }[]> => {
    const res = await page.request.get(`${rest}/${table}?select=id&${column}=ilike.E2E*&created_at=gte.${since}`, { headers });
    expect(res.ok(), `${table}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  // One row at a time, so a row the app won't let go of doesn't stop the rest.
  const remove = (table: string, filter: string) => page.request.delete(`${rest}/${table}?${filter}`, { headers });

  // Stock items first: their stock movements would otherwise hold on to the projects.
  for (const { id } of await rows("inventory_items", "name")) await remove("inventory_items", `id=eq.${id}`);
  for (const { id } of await rows("jobs", "title")) {
    await remove("invoices", `job_id=eq.${id}&status=eq.draft`);
    await remove("jobs", `id=eq.${id}`);
  }
  for (const [table, column] of [["assets", "name"], ["appointments", "title"], ["suppliers", "name"], ["departments", "name"]]) {
    for (const { id } of await rows(table, column)) await remove(table, `id=eq.${id}`);
  }
  // Walk-in clients are user accounts, so they go through the same function as Clients > Delete.
  for (const { id } of await rows("profiles", "full_name")) {
    await page.request.post(`${process.env.VITE_SUPABASE_URL}/functions/v1/admin-delete-user`, { headers, data: { user_id: id } });
  }
});
