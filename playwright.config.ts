import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: "http://localhost:3000",
    ...devices["Pixel 7"],
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: { command: "pnpm build && pnpm start", url: "http://localhost:3000", reuseExistingServer: true, timeout: 180_000 },
});
