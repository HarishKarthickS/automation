import { defineConfig } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? "3101");
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e", timeout: 30_000, workers: 1, retries: process.env.CI ? 1 : 0,
  use: { baseURL, timezoneId: "Asia/Kolkata", trace: "retain-on-failure" },
  webServer: { command: `pnpm start --hostname 127.0.0.1 --port ${port}`, url: baseURL, reuseExistingServer: !process.env.CI }
});
