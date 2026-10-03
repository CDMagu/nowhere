import { test, expect } from "@playwright/test";

test("overview, running, football, recovery and session details", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Your effort. In perspective." }),
  ).toBeVisible();
  await expect(page.getByText("Total distance", { exact: true })).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(6);
  await page.screenshot({
    path: "../data/qa/desktop-overview.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Running", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Fastest sessions this period" }),
  ).toBeVisible();
  await page.locator(".activity-name").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lap splits" })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("row")).not.toHaveCount(1);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Football", exact: true }).click();
  await expect(
    page.getByText("Football sessions", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".activity-name").first()).toContainText(
    "five-a-side",
  );
  await page
    .getByRole("button", { name: "Health & recovery", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your overnight HRV" }),
  ).toBeVisible();
  await expect(page.locator(".recharts-surface")).not.toHaveCount(0);
  expect(errors).toEqual([]);
});

test("search, sport filters and comparisons", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Activities", exact: true }).click();
  await page.getByLabel("Filter sport").selectOption("running");
  await expect(page.locator(".activity-name").first()).not.toContainText(
    "five-a-side",
  );
  await page.getByLabel("Search activities").fill("long run");
  await expect(page.locator(".activity-name").first()).toContainText(
    "Sunday long run",
  );
  await page.getByLabel("Search activities").fill("");
  await page.locator("tbody input[type=checkbox]").nth(0).check();
  await page.locator("tbody input[type=checkbox]").nth(1).check();
  await page.getByRole("button", { name: "Compare (2/3)" }).click();
  await expect(
    page.getByRole("dialog", { name: "Session comparison" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("Date range").selectOption("7");
  await expect(page.getByLabel("Date range")).toHaveValue("7");
});

test("profile persistence, imperial units, exports and unconnected live state", async ({
  page,
  request,
}) => {
  const original = (await (await request.get("/api/status")).json()).profile;
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("First name", { exact: true }).fill("Jordan");
    await page
      .getByLabel("Garmin model", { exact: true })
      .fill("Fixture watch");
    await page.getByLabel("Distance & pace units").selectOption("imperial");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Your profile has been saved.")).toBeVisible();
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await expect(page.getByText("WELCOME BACK, JORDAN")).toBeVisible();
    await expect(page.locator(".stat-value").first()).toContainText("mi");
    await page.getByRole("button", { name: "My Garmin", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Your next chapter starts here" }),
    ).toBeVisible();
    await expect(page.locator(".stat-value").first()).toContainText("—");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Check connection" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Garmin MCP is not installed",
    );
    const csv = await request.get("/api/export?source=demo");
    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("distance_meters");
    const backup = await request.get("/api/backup");
    expect((await backup.body()).subarray(0, 15).toString()).toBe(
      "SQLite format 3",
    );
  } finally {
    await request.put("/api/profile", { data: original });
  }
});

test("mobile layout fits and navigation remains usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByText("Total distance", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: "../data/qa/mobile-overview.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByLabel("First name", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
});

test("analysis selection, all time, exports and persistence", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Build your view" }),
  ).toBeVisible();
  await page.getByLabel("Distance", { exact: true }).uncheck();
  await expect(
    page.getByRole("heading", { name: "Cumulative distance" }),
  ).toHaveCount(0);
  await page.getByLabel("Running power", { exact: true }).check();
  await expect(
    page.getByRole("heading", { name: "Running power", exact: true }),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: "Running", exact: true }).uncheck();
  await expect(
    page
      .getByText("No recorded values in this period.", { exact: false })
      .first(),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: "Running", exact: true }).check();
  for (const period of [
    "daily",
    "biweekly",
    "monthly",
    "six_months",
    "year",
    "all",
  ]) {
    const response = page.waitForResponse(
      (r) =>
        r.url().includes("/api/dashboard?") &&
        r.url().includes(`timeframe=${period}`),
    );
    await page.getByLabel("Date range").selectOption(period);
    expect((await response).ok()).toBeTruthy();
    await expect(
      page.getByRole("heading", { name: "Build your view" }),
    ).toBeVisible();
  }
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export selected analysis" }).click();
  expect((await download).suggestedFilename()).toContain(
    "nowhere-analysis-demo-",
  );
  await page.reload();
  await page.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(page.getByLabel("Distance", { exact: true })).not.toBeChecked();
  await expect(page.getByLabel("Running power", { exact: true })).toBeChecked();
});

test("themes, contrast, persistence and compact analysis", async ({ page }) => {
  await page.goto("/");
  for (const theme of ["light", "dark"]) {
    await page.getByLabel("Appearance").selectOption(theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const tab of [
      "Overview",
      "Running",
      "Football",
      "Health & recovery",
      "Activities",
      "Analysis",
      "Settings",
    ]) {
      await page.getByRole("button", { name: tab, exact: true }).click();
      await expect(page.locator("h1")).toBeVisible();
      const contrast = await page.evaluate(() => {
        const tokens = getComputedStyle(document.documentElement);
        const lum = (key: string) => {
          const c = tokens
            .getPropertyValue(key)
            .trim()
            .slice(1)
            .match(/.{2}/g)!
            .map((v) => parseInt(v, 16) / 255)
            .map((v) =>
              v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
            );
          return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
        };
        const ratio = (a: string, b: string) => {
          const x = lum(a),
            y = lum(b);
          return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
        };
        return Math.min(
          ...[
            "--surface",
            "--background",
            "--surface-raised",
            "--accent-soft",
          ].flatMap((bg) => [ratio("--text", bg), ratio("--muted", bg)]),
          ratio("--accent", "--surface"),
          ratio("--on-accent", "--accent"),
        );
      });
      expect(contrast, `${theme} ${tab}`).toBeGreaterThanOrEqual(4.5);
    }
    await page.getByRole("button", { name: "Analysis", exact: true }).click();
    await page.screenshot({
      path: `../data/qa/${theme}-analysis.png`,
      fullPage: true,
    });
  }
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Analysis", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Build your view" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: "../data/qa/dark-mobile-analysis.png",
    fullPage: true,
  });
  await page.getByLabel("Appearance").selectOption("light");
  await page.screenshot({
    path: "../data/qa/light-mobile-analysis.png",
    fullPage: true,
  });
});

test("system appearance responds to changes and larger text fits analysis", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Analysis", exact: true }).click();
  await page.evaluate(() => (document.documentElement.style.fontSize = "32px"));
  await expect(
    page.getByRole("heading", { name: "Build your view" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});

test("imported activity names stay text and selected CSV neutralizes formulas", async ({
  page,
}) => {
  const name =
    '\t=HYPERLINK("https://attacker.invalid") <img src=x onerror="window.xss=1">';
  await page.route("**/api/dashboard?**", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.activities[0].name = name;
    await route.fulfill({ response, json: data });
  });
  await page.goto("/");
  await expect(page.locator(".activity-name").first()).toContainText(
    "<img src=x",
  );
  expect(await page.evaluate(() => "xss" in window)).toBe(false);
  await page.getByRole("button", { name: "Analysis", exact: true }).click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export selected analysis" }).click();
  const download = await pending;
  const stream = await download.createReadStream();
  let csv = "";
  for await (const chunk of stream!) csv += chunk.toString();
  expect(csv).toContain("\"'\t=HYPERLINK");
});
