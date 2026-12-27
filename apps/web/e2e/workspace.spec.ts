import { test, expect, type BrowserContext } from "@playwright/test";
const at = "2026-10-21T00:00:00.000Z";
function job(i: number, user: string) {
  return { id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, name: `${user} automation ${i}`, code: "console.log('demo')", description: null, runtime: "nodejs20", cronExpr: "*/5 * * * *", timezone: "UTC", timeoutSeconds: 30, enabled: true, tags: [], isTemplatePublished: false, cloneCount: 0, createdAt: at, updatedAt: at, nextRunAt: at, lastRunAt: null, publishedAt: null };
}
function run(i: number, status = "succeeded") {
  return { id: job(100 + i, "").id, automationId: job(1, "").id, status, attempt: 1, startedAt: at,
    finishedAt: status === "queued" ? null : at, durationMs: status === "queued" ? null : 120,
    output: "", error: null, failureCategory: null, failureRetriable: null, exitCode: null, triggeredBy: "manual" };
}
async function fixture(context: BrowserContext, baseURL: string) {
  let user: string | null = "Alice";
  const removed = new Set<string>();
  let created: ReturnType<typeof job> | null = null;
  let runReads = 0;
  await context.addCookies([{ name: "caas.session_token", value: "local-fixture-only", url: baseURL }]);
  await context.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url());
    let payload: unknown = {};
    if (path.pathname.endsWith("/auth/sign-out")) user = null;
    else if (path.pathname.endsWith("/auth/sign-in/email")) user = route.request().postDataJSON().email.startsWith("bob") ? "Bob" : "Alice";
    else if (path.pathname.endsWith("/session")) payload = { user: user ? { id: user, name: user, email: `${user.toLowerCase()}@example.invalid`, isAdmin: false, suspended: false, role: "user" } : null, session: user ? { id: user, userId: user, expiresAt: "2099-01-01" } : null };
    else if (path.pathname.endsWith("/csrf-token")) payload = { csrfToken: "fixture-token" };
    else if (path.pathname.endsWith("/runtimes")) payload = { items: [{ id: "nodejs20", label: "Node.js", version: "v22" }, { id: "python312", label: "Python", version: "3.12" }], message: null };
    else if (path.pathname.endsWith("/onboarding/status")) payload = { status: { completed: true, progressPercent: 100, steps: [], nextStep: null } };
    else if (path.pathname.endsWith("/dashboard/overview")) payload = { overview: { counts: { totalAutomations: 25 - removed.size, activeAutomations: 25 - removed.size, pausedAutomations: 0 }, automations: Array.from({ length: 12 }, (_, i) => job(i + 1, user ?? "none")).filter((item) => !removed.has(item.id)), needsAttention: [], reliability: { successRate: 100 }, kpi: null } };
    else if (path.pathname.endsWith("/schedule-preview")) {
      if (path.searchParams.get("cronExpr") === "wrong cron") {
        await route.fulfill({ status: 400, json: { message: "Check the cron fields." } });
        return;
      }
      payload = { occurrences: [at, "2026-10-21T00:05:00.000Z", "2026-10-21T00:10:00.000Z"] };
    }
    else if (path.pathname.endsWith("/automations")) {
      if (route.request().method() === "POST") {
        if (!created) {
          created = { ...job(501, user ?? "none"), ...route.request().postDataJSON() };
          await route.fulfill({ status: 503, json: { message: "The response was interrupted. Try saving again." } });
          return;
        }
        payload = { automation: created };
      } else {
        const start = path.searchParams.has("cursor") ? 21 : 1;
        payload = { items: Array.from({ length: start === 1 ? 20 : 5 }, (_, i) => job(start + i, user ?? "none")), nextCursor: start === 1 ? job(20, "").id : null };
      }
    }
    else if (/\/automations\/[^/]+\/trigger$/.test(path.pathname)) payload = { runId: run(1).id };
    else if (/\/automations\/[^/]+\/runs$/.test(path.pathname)) payload = path.searchParams.has("cursor")
      ? { items: [run(2, "failed")], nextCursor: null }
      : { items: [run(1, runReads < 2 ? "queued" : "failed")], nextCursor: run(1).id };
    else if (/\/runs\/[^/]+$/.test(path.pathname)) {
      runReads++;
      payload = path.pathname.endsWith(run(1).id)
        ? { run: runReads === 1 ? run(1, "queued") : { ...run(1, "failed"), output: "starting report", error: "report failed" } }
        : { run: { ...run(2, "failed"), error: "previous run failed" } };
    }
    else if (/\/automations\/[^/]+\/secrets$/.test(path.pathname)) payload = { items: [] };
    else if (/\/automations\/[^/]+$/.test(path.pathname)) {
      const id = path.pathname.split("/").at(-1)!;
      if (route.request().method() === "DELETE") { removed.add(id); await route.fulfill({ status: 204, body: "" }); return; }
      const record = created?.id === id ? created : job(Number(id.slice(-12)), user ?? "none");
      payload = { automation: route.request().method() === "PUT" ? { ...record, ...route.request().postDataJSON() } : record };
    }
    await route.fulfill({ json: payload });
  });
}
test.beforeEach(async ({ context, baseURL }) => {
  if (!baseURL) throw new Error("Playwright requires the local workspace URL");
  await fixture(context, baseURL);
});
test("keeps an explicit timezone choice and offers an available Node runtime", async ({ page }) => {
  await page.goto("/automations/new");
  await page.getByRole("combobox", { name: "Timezone", exact: true }).click();
  await page.getByRole("option", { name: "UTC", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Timezone", exact: true })).toHaveText("UTC");
  await page.getByRole("combobox", { name: "Runtime", exact: true }).click();
  await page.getByRole("option", { name: "Node.js", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Runtime", exact: true })).toHaveText("Node.js");
  await expect(page.getByRole("combobox", { name: "Timezone", exact: true })).toHaveText("UTC");
});
test("previews schedules, reports invalid cron and safely retries a paused first save", async ({ page }) => {
  const requests: Array<{ key: string | undefined; body: { enabled: boolean; cronExpr: string } }> = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname.endsWith("/automations")) {
      requests.push({ key: request.headers()["idempotency-key"], body: request.postDataJSON() });
    }
  });
  await page.goto("/automations/new");
  await page.getByLabel("Name", { exact: true }).fill("Report check");
  await expect(page.getByRole("switch")).not.toBeChecked();
  await expect(page.getByRole("heading", { name: "Upcoming occurrences" })).toBeVisible();
  await expect(page.locator("ol time")).toHaveCount(3);
  await page.getByRole("combobox", { name: "Frequency" }).click();
  await page.getByRole("option", { name: "Custom cron expression" }).click();
  const cron = page.getByRole("textbox", { name: "Cron expression", exact: true });
  await cron.fill("wrong cron");
  await expect(page.getByText("Check the cron fields.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create automation", exact: true }).click();
  await expect(cron).toBeFocused();
  expect(requests).toHaveLength(0);
  await cron.fill("*/15 * * * *");
  await expect(page.locator("ol time")).toHaveCount(3);
  await page.getByRole("button", { name: "Create automation", exact: true }).click();
  await expect(page.getByText("The response was interrupted. Try saving again.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create automation", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(job(501, "").id + "$"));
  await expect(page.getByText("Paused schedule", { exact: true })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0].key).toBeTruthy();
  expect(requests[0]).toEqual(requests[1]);
  expect(requests[0].body).toMatchObject({ enabled: false, cronExpr: "*/15 * * * *" });
});
test("opens the queued manual run, loads both log streams and navigates to older runs", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/automations/" + job(1, "").id);
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page).toHaveURL(new RegExp("/runs\\?run=" + run(1).id));
  await expect(page.getByText("Waiting for the worker")).toBeVisible();
  await expect(page.getByText("starting report", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("report failed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Inspect failed run/ }).click();
  await expect(page.getByText("previous run failed", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
test("navigates beyond the dashboard's twelve-item preview", async ({ page }) => {
  await page.goto("/automations");
  await expect(page.getByRole("link", { name: "Alice automation 20", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("link", { name: "Alice automation 25", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(page.getByRole("link", { name: "Alice automation 1", exact: true })).toBeVisible();
});
test("does not reuse the previous account's private query data after client navigation", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: "Alice automation 1", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Open account menu/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email", { exact: true }).fill("bob@example.invalid");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password-123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("link", { name: "Bob automation 1", exact: true })).toBeVisible();
  await expect(page.getByText("Alice automation 1", { exact: true })).toHaveCount(0);
});
test("refreshes the workspace after a direct detail-page deletion", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Alice automation 1", exact: true }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Alice automation 1");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("link", { name: "Alice automation 1", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Alice automation 2", exact: true })).toBeVisible();
});
test("resets private editor state when another tab changes accounts", async ({ page, context }) => {
  await page.goto(`/automations/${job(1, "").id}`);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Alice automation 1");
  const other = await context.newPage(); await other.goto("/login");
  await other.getByLabel("Email", { exact: true }).fill("bob@example.invalid");
  await other.getByLabel("Password", { exact: true }).fill("fixture-password-123");
  await other.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Bob automation 1");
});
