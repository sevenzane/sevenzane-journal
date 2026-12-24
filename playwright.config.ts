import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:4437";
export default defineConfig({
  testDir: "tests",
  use: {
    baseURL,
    trace: "retain-on-failure",
    permissions: ["clipboard-read", "clipboard-write"],
  },
  webServer: [
    {
      command: "pnpm dev --host 127.0.0.1 --port 4438 --ignore-lock",
      url: "http://127.0.0.1:4438",
    },
    {
      command: "pnpm preview --host 127.0.0.1 --port 4437 --ignore-lock",
      url: baseURL,
    },
  ],
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { viewport: { width: 390, height: 844 } } },
  ],
});
