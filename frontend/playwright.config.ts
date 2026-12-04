import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";
const credentialTestDir = realpathSync(
  mkdtempSync(join(tmpdir(), "nowhere-e2e-credentials-")),
);
export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  use: {
    baseURL: "http://127.0.0.1:8001",
    headless: true,
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `${process.platform === "win32" ? "../.venv-app/Scripts/python.exe" : "../.venv-app/bin/python"} -m uvicorn backend.app.main:app --app-dir .. --host 127.0.0.1 --port 8001`,
    url: "http://127.0.0.1:8001/api/health",
    reuseExistingServer: false,
    env: {
      APP_DATA_DIR: "../data/e2e",
      GARMINTOKENS: join(credentialTestDir, "garmin"),
      GARMINTOKENS_BASE64: join(credentialTestDir, "legacy-base64"),
      GARMIN_MCP_COMMAND: "nowhere-test-no-garmin-installed",
    },
  },
});
