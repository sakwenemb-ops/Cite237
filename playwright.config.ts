import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: "http://localhost:3000",
    ...devices["Pixel 7"],
    // Most users in Yaoundé browse in French; English phones are auto-routed to /en (tested separately).
    locale: "fr-FR",
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: {
    command: "pnpm build && pnpm start",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 180_000,
    // Production build with test-only settings: mock SMS allowed, fixed OTP secret.
    env: { OTP_SECRET: "e2e-only-otp-secret-0123456789abcdef", ALLOW_MOCK_SMS: "true", ALLOW_MOCK_PAYMENTS: "true", MOCK_TRANSFERS_AUTOCOMPLETE: "true" },
  },
});
