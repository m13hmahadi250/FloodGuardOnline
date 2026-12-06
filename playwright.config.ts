import { defineConfig } from "@playwright/test";

const browserName = ["chromium", "firefox", "webkit"].includes(process.env.PLAYWRIGHT_BROWSER || "")
  ? process.env.PLAYWRIGHT_BROWSER as "chromium" | "firefox" | "webkit" : "chromium";

export default defineConfig({
  testDir: "./tests/browser",
  outputDir: `test-results/${browserName}`,
  timeout: 120000,
  expect: { timeout: 15000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    browserName,
    baseURL: "http://127.0.0.1:3000",
    viewport: { width: 1440, height: 900 },
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: browserName === "chromium" ? {
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
        : {}),
      args: process.env.PLAYWRIGHT_CHROMIUM_ARGS
        ? JSON.parse(process.env.PLAYWRIGHT_CHROMIUM_ARGS)
        : [],
    } : {},
  },
  webServer: [
    {
      command:
        "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 3000 --strictPort",
      url: "http://127.0.0.1:3000",
      env: { DISABLE_HMR: "true" },
      reuseExistingServer: !process.env.CI,
      timeout: 30000,
    },
    {
      command: "node --import tsx server/index.ts",
      url: "http://127.0.0.1:2567/health",
      env: { HOST: "127.0.0.1", PORT: "2567" },
      reuseExistingServer: !process.env.CI,
      timeout: 30000,
    },
  ],
});
