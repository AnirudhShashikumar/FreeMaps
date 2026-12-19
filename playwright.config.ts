import { defineConfig } from "@playwright/test";

const port = 3319;
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL: `http://localhost:${port}`,
    browserName: "chromium",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npm run start -- --port ${port}`,
    url: `http://localhost:${port}`,
    timeout: 30_000,
    env: { ABLY_API_KEY: "test.demo:browser-fixture", TRANSMITTER_ACCESS_CODE: "T".repeat(43) },
  },
});
