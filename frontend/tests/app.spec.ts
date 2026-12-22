import { test, expect } from "@playwright/test";
import { stepPeriod } from "../src/periodNavigation";

test("weekly goal shows remaining distance and uses the profile's current week", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2025-04-07T12:00:00Z") });
  let today = "2025-04-12";
  let units = "metric";
  let weeklyDistance = 24;
  let refreshFails = false;
  await page.route("**/api/status", async (route) => {
    const response = await route.fetch();
    const status = await response.json();
    await route.fulfill({
      response,
      json: {
        ...status,
        today,
        profile: { ...status.profile, units, weekly_goal_km: 30 },
      },
    });
  });
  await page.route("**/api/dashboard?*", async (route) => {
    if (refreshFails) {
      await route.fulfill({ status: 503, json: { detail: "Refresh failed" } });
      return;
    }
    const response = await route.fetch();
    const dashboard = await response.json();
    await route.fulfill({
      response,
      json: {
        ...dashboard,
        week_distance_km: weeklyDistance,
        week_distance_date: today,
      },
    });
  });

  const card = page.locator(".goal-card");
  await page.goto("/");
  await expect(card).toContainText("6.0 km remaining · 1 day left after today");
  await page.getByLabel("Period end date").fill("2025-04-01");
  await page.getByRole("button", { name: "Running", exact: true }).click();
  await expect(card).toContainText("6.0 km remaining · 1 day left after today");

  weeklyDistance = 0;
  today = "2025-04-14";
  await page.clock.runFor(3100);
  await expect(card).toContainText("30.0 km remaining · 6 days left after today");

  today = "2025-04-13";
  units = "imperial";
  weeklyDistance = 24;
  await page.reload();
  await expect(card).toContainText("3.7 mi remaining · Last day this week");

  weeklyDistance = 29.996;
  await page.reload();
  await expect(card).toContainText("Less than 0.1 mi remaining");
  await expect(card).toContainText("99%");

  weeklyDistance = 29.999999999999996;
  await page.reload();
  await expect(card).toContainText("Goal reached · Last day this week");
  await expect(card).toContainText("100%");

  refreshFails = true;
  today = "2025-04-14";
  await page.clock.runFor(3100);
  await expect(card).toContainText("Weekly goal progress unavailable.");
  await expect(card).not.toContainText("Goal reached");
});

test("period steps use each preset's interval and retain the preferred day", () => {
  const today = "2024-03-31";
  for (const [preset, end] of Object.entries({
    daily: "2024-03-30",
    "7": "2024-03-24",
    biweekly: "2024-03-17",
    "28": "2024-03-03",
    "90": "2024-01-01",
    monthly: "2024-02-29",
    six_months: "2023-09-30",
    year: "2023-03-31",
    all: "",
  })) {
    const previous = stepPeriod({ end: "" }, preset, today, -1);
    expect(previous.end, preset).toBe(end);
    expect(stepPeriod(previous, preset, today, 1).end, preset).toBe("");
  }
  const fromLeapDay = stepPeriod(
    { end: "2024-02-29" },
    "year",
    "2025-12-01",
    -1,
  );
  expect(fromLeapDay.end).toBe("2023-02-28");
  expect(stepPeriod(fromLeapDay, "year", "2025-12-01", 1).end).toBe(
    "2024-02-29",
  );
  const earliest = stepPeriod({ end: "1970-01-31" }, "monthly", today, -1);
  expect(earliest.end).toBe("1970-01-01");
  expect(stepPeriod(earliest, "monthly", today, 1).end).toBe("1970-02-28");
});

test.describe("period navigation", () => {
  test.use({
    timezoneId: "America/Los_Angeles",
    viewport: { width: 390, height: 844 },
  });

  test("steps through ranges and returns to the profile's today", async ({
    page,
  }) => {
    await page.clock.install();
    let today = "2025-04-10";
    await page.route("**/api/status", async (route) => {
      const response = await route.fetch();
      const status = await response.json();
      await route.fulfill({
        response,
        json: {
          ...status,
          today,
          profile: { ...status.profile, timezone: "Pacific/Auckland" },
        },
      });
    });
    await page.route("**/api/dashboard?*", async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.has("end")) return route.continue();
      url.searchParams.set("end", today);
      await route.fulfill({ response: await route.fetch({ url: url.href }) });
    });
    await page.goto("/");
    const end = page.getByLabel("Period end date");
    const preset = page.getByLabel("Date range");
    const previous = page.getByRole("button", { name: "Previous period" });
    const next = page.getByRole("button", { name: "Next period" });
    const jumpToToday = page.getByRole("button", {
      name: "Today",
      exact: true,
    });
    await expect(end).toHaveValue(today);
    await expect(next).toBeDisabled();
    await expect(jumpToToday).toBeDisabled();
    await page.getByRole("button", { name: "My Garmin" }).click();
    await page.getByRole("button", { name: "Running", exact: true }).click();
    await preset.selectOption("monthly");
    await end.fill("2025-03-31");
    const february = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/dashboard" &&
        url.searchParams.get("end") === "2025-02-28"
      );
    });
    await previous.press("Enter");
    const result = await february;
    expect(result.ok()).toBeTruthy();
    expect(
      Object.fromEntries(new URL(result.url()).searchParams),
    ).toMatchObject({
      source: "live",
      sport: "running",
      timeframe: "monthly",
    });
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "29 January 2025 – 28 February 2025" }),
    ).toBeVisible();
    await next.click();
    await expect(end).toHaveValue("2025-03-31");
    await next.click();
    await expect(end).toHaveValue(today);
    await expect(next).toBeDisabled();

    await preset.selectOption("7");
    await previous.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(end).toHaveValue("2025-03-27");
    await expect(
      page.getByText("21 March 2025 – 27 March 2025", { exact: true }),
    ).toBeVisible();
    await preset.selectOption("all");
    await expect(previous).toHaveCount(0);
    await expect(next).toHaveCount(0);
    const defaultRange = page.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        url.pathname === "/api/dashboard" &&
        url.searchParams.get("timeframe") === "all" &&
        !url.searchParams.has("end")
      );
    });
    await jumpToToday.click();
    await defaultRange;
    await expect(end).toHaveValue(today);

    await preset.selectOption("year");
    await end.fill("1970-01-02");
    await previous.click();
    await expect(end).toHaveValue("1970-01-01");
    await expect(previous).toBeDisabled();
    await expect(next).toBeEnabled();

    await end.fill("2025-04-09");
    today = "2025-04-08";
    await page.clock.runFor(3100);
    await expect(end).toHaveValue(today);
    await expect(jumpToToday).toBeDisabled();
    await expect(page.getByText(/– 8 April 2025$/)).toBeVisible();

    for (const theme of ["light", "dark"]) {
      await page.getByLabel("Appearance").selectOption(theme);
      await expect(previous).toBeInViewport();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
  });

  test("a failed period request leaves the date controls available", async ({
    page,
  }) => {
    await page.route("**/api/dashboard?*", async (route) => {
      if (!new URL(route.request().url()).searchParams.has("end"))
        return route.continue();
      await route.fulfill({
        status: 503,
        json: { detail: "Training data unavailable" },
      });
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Previous period" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Training data unavailable",
    );
    await page.getByRole("button", { name: "Today", exact: true }).click();
    await expect(
      page.getByText("Total distance", { exact: true }),
    ).toBeVisible();
  });
});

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

test("activity headings sort the filtered log and keep missing values at the bottom", async ({
  page,
}) => {
  const activity = (name: string, day: string, values: object = {}) => ({
    id: name,
    name,
    start_time: `2025-04-${day}T08:00:00`,
    sport: "running",
    type: "running",
    ...values,
  });
  await page.route("**/api/dashboard?*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        activities: [
          activity("Missing metrics run", "04"),
          activity("Long run", "03", {
            start_time: "2025-04-03 18:00:00",
            distance_meters: 10000,
            duration_seconds: 3200,
            pace_seconds_km: 320,
            avg_hr_bpm: 140,
          }),
          activity("Football match", "03", {
            start_time: "2025-04-03T8:00:00",
            sport: "football",
            type: "soccer",
            distance_meters: 8000,
            duration_seconds: 4000,
            pace_seconds_km: 500,
            avg_hr_bpm: 170,
          }),
          activity("Fast run", "01", {
            distance_meters: 5000,
            duration_seconds: 1200,
            pace_seconds_km: 240,
            avg_hr_bpm: 160,
          }),
        ],
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Activities", exact: true }).click();
  const dates = page.getByRole("columnheader", { name: "Activity date" });
  const names = page.locator("tbody .activity-name strong");
  await expect(dates).toHaveAttribute("aria-sort", "descending");
  await expect(names).toHaveText([
    "Missing metrics run",
    "Long run",
    "Football match",
    "Fast run",
  ]);
  await dates.getByRole("button").press("Enter");
  await expect(dates).toHaveAttribute("aria-sort", "ascending");
  await expect(names).toHaveText([
    "Fast run",
    "Football match",
    "Long run",
    "Missing metrics run",
  ]);

  for (const [label, direction, first, last] of [
    [
      "Distance",
      "descending",
      ["Long run", "Football match", "Fast run"],
      ["Missing metrics run"],
    ],
    [
      "Duration",
      "descending",
      ["Football match", "Long run", "Fast run"],
      ["Missing metrics run"],
    ],
    [
      "Pace",
      "ascending",
      ["Fast run", "Long run"],
      ["Missing metrics run", "Football match"],
    ],
    [
      "Avg. HR",
      "descending",
      ["Football match", "Fast run", "Long run"],
      ["Missing metrics run"],
    ],
  ] as const) {
    const header = page.getByRole("columnheader", { name: label, exact: true });
    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", direction);
    await expect(names).toHaveText([...first, ...last]);
    await header.getByRole("button").click();
    await expect(header).toHaveAttribute(
      "aria-sort",
      direction === "ascending" ? "descending" : "ascending",
    );
    await expect(names).toHaveText([...first.toReversed(), ...last]);
  }
  await expect(page.locator("th[aria-sort]")).toHaveCount(1);
  await page.getByRole("checkbox", { name: /Compare Fast run/ }).check();
  await page.getByLabel("Filter sport").selectOption("running");
  await page.getByLabel("Search activities").fill("run");
  await expect(names).toHaveText([
    "Long run",
    "Fast run",
    "Missing metrics run",
  ]);
  await expect(
    page.getByRole("checkbox", { name: /Compare Fast run/ }),
  ).toBeChecked();
});

test("filtered activity CSV uses the visible order, selected units and safe text", async ({
  page,
  request,
}) => {
  const { today } = await (await request.get("/api/status")).json();
  const end = new Date(`${today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 14);
  const date = end.toISOString().slice(0, 10);
  await page.route("**/api/status", async (route) => {
    const response = await route.fetch();
    const status = await response.json();
    await route.fulfill({
      response,
      json: { ...status, profile: { ...status.profile, units: "imperial" } },
    });
  });
  await page.route("**/api/dashboard?*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    if (data.end === date) {
      const running = data.activities.filter(
        (a: { sport: string }) => a.sport === "running",
      );
      const football = data.activities.find(
        (a: { sport: string }) => a.sport === "football",
      );
      Object.assign(running[0], {
        name: '=1+1, "test"',
        distance_meters: 1609.344,
        duration_seconds: 600,
        pace_seconds_km: 312.5,
        avg_hr_bpm: null,
      });
      Object.assign(running[1], {
        name: "Long test",
        distance_meters: 3218.688,
      });
      football.name = "Football test";
    }
    await route.fulfill({ response, json: data });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Activities", exact: true }).click();
  await page.getByLabel("Date range").selectOption("7");
  await page.getByLabel("Period end date").fill(date);
  await page.getByLabel("Filter sport").selectOption("running");
  await page.getByLabel("Search activities").fill("test");
  await page
    .getByRole("columnheader", { name: "Distance" })
    .getByRole("button")
    .click();
  await expect(page.locator("tbody .activity-name strong")).toHaveText([
    "Long test",
    '=1+1, "test"',
  ]);

  const exportButton = page.getByRole("button", {
    name: "Export filtered CSV",
  });
  const pending = page.waitForEvent("download");
  await exportButton.click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe(
    "nowhere-activities-demo-filtered.csv",
  );
  let csv = "";
  for await (const chunk of (await download.createReadStream())!)
    csv += chunk.toString();
  const rows = csv.split("\r\n");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toContain('"Distance (mi)","Duration (s)","Pace (s/mi)"');
  expect(rows[1]).toMatch(/^"Long test",/);
  expect(rows[2]).toMatch(/^"'=1\+1, ""test""","\d{4}-\d{2}-\d{2}T07:30:00",/);
  expect(rows[2]).toMatch(/,"1","600","502\.92[\d]*",""$/);
  await expect(
    page.getByRole("link", { name: "Export all activities as CSV" }),
  ).toHaveAttribute("href", "/api/export?source=demo&format=csv");
  await page.getByLabel("Search activities").fill("no matching activity");
  await expect(exportButton).toBeDisabled();

  await page.setViewportSize({ width: 768, height: 1000 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "32px";
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    768,
  );
  expect(
    (await page.getByLabel("Search activities").boundingBox())?.width,
  ).toBeGreaterThan(80);

  await page.setViewportSize({ width: 320, height: 1000 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "40px";
  });
  expect(
    await exportButton.evaluate(
      (button) => button.getBoundingClientRect().right,
    ),
  ).toBeLessThanOrEqual(320);
});

test("activity distance and duration ranges match recorded values and filtered CSV", async ({
  page,
}) => {
  await page.route("**/api/status", async (route) => {
    const response = await route.fetch();
    const status = await response.json();
    await route.fulfill({
      response,
      json: { ...status, profile: { ...status.profile, units: "imperial" } },
    });
  });
  await page.route("**/api/dashboard?*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const activities = [
      { name: "Exact run", distance_meters: 1609.344, duration_seconds: 601.2 },
      {
        name: "Longer run",
        distance_meters: 1609.344,
        duration_seconds: 601.21,
      },
      {
        name: "Below limit run",
        distance_meters: 1609.344,
        duration_seconds: 601.19,
      },
      { name: "Shorter run", distance_meters: 800, duration_seconds: 600 },
      { name: "Run without distance", duration_seconds: 600 },
      { name: "Run without duration", distance_meters: 1609.344 },
      {
        name: "Football session",
        sport: "football",
        type: "soccer",
        distance_meters: 1609.344,
        duration_seconds: 600,
      },
    ].map((activity) => ({
      id: activity.name,
      sport: "running",
      type: "running",
      start_time: `${data.end}T12:00:00`,
      ...activity,
    }));
    await route.fulfill({ response, json: { ...data, activities } });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Activities", exact: true }).click();
  await page.getByLabel("Filter sport").selectOption("running");
  await page
    .getByText("Distance and duration filters", { exact: true })
    .click();
  const names = page.locator("tbody .activity-name strong");
  await expect(names).toHaveCount(6);
  const minDistance = page.getByLabel("Min distance (mi)");
  const maxDistance = page.getByLabel("Max distance (mi)");
  const minDuration = page.getByLabel("Min duration (min)");
  const maxDuration = page.getByLabel("Max duration (min)");
  await minDistance.fill("1");
  await expect(names).toHaveText([
    "Exact run",
    "Longer run",
    "Below limit run",
    "Run without duration",
  ]);
  await minDuration.fill("10.02");
  await maxDuration.fill("10.02");
  await maxDistance.fill("1,0");
  await expect(names).toHaveText(["Exact run"]);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "1 activity in the selected period" }),
  ).toBeVisible();

  const exportButton = page.getByRole("button", {
    name: "Export filtered CSV",
  });
  const pending = page.waitForEvent("download");
  await exportButton.click();
  let csv = "";
  for await (const chunk of (await (await pending).createReadStream())!)
    csv += chunk.toString();
  expect(csv.split("\r\n")).toHaveLength(2);
  expect(csv).toContain('"Exact run"');

  await page.getByRole("button", { name: "Previous period" }).click();
  await expect(names).toHaveText(["Exact run"]);
  const ranges = page.getByText("Distance and duration filters (active)", {
    exact: true,
  });
  await ranges.click();
  await expect(maxDuration).toHaveValue("10.02");
  await page.getByLabel("Filter sport").selectOption("running");

  await maxDistance.fill("0");
  await expect(page.getByRole("alert")).toContainText(
    "minimum cannot be greater",
  );
  await expect(exportButton).toBeDisabled();
  await minDistance.fill("-1");
  await expect(page.getByRole("alert")).toContainText("non-negative number");
  await ranges.click();
  await expect(minDistance).toBeHidden();
  await expect(page.getByRole("alert")).toBeVisible();
  await ranges.click();
  await page.getByRole("button", { name: "Reset ranges" }).click();
  await expect(minDistance).toHaveValue("");
  await expect(maxDuration).toHaveValue("");
  await expect(page.getByLabel("Filter sport")).toHaveValue("running");
  await expect(names).toHaveCount(6);
  await minDistance.fill("   ");
  await expect(page.getByText("Distance and duration filters", { exact: true })).toBeVisible();
  await expect(names).toHaveCount(6);
});

test("favourite sessions persist across reload and filter the activity log", async ({
  page,
  request,
}) => {
  const dashboard = await (
    await request.get("/api/dashboard?source=demo")
  ).json();
  const activity = dashboard.activities[0];
  const favouritePath = `/api/activities/${encodeURIComponent(activity.id)}/favourite?source=demo`;
  try {
    await request.put(favouritePath, { data: { favourite: false } });
    await page.goto("/");
    await page.getByRole("button", { name: "Activities", exact: true }).click();
    const first = page.getByRole("button", { name: /^Favourite / }).first();
    const favouritesOnly = page.getByRole("checkbox", {
      name: "Favourites only",
    });
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await first.press("Space");
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expect(first).toBeFocused();
    await page.reload();
    await page.getByRole("button", { name: "Activities", exact: true }).click();
    await favouritesOnly.check();
    await page.getByLabel("Date range").selectOption("7");
    await expect(favouritesOnly).toBeChecked();
    await expect(page.locator("tbody .activity-name strong")).toHaveText([
      activity.name,
    ]);
    await expect(first).toHaveAttribute("aria-pressed", "true");
    const saveGate = Promise.withResolvers<void>();
    await page.route("**/favourite?source=demo", async (route) => {
      await saveGate.promise;
      await route.continue();
    });
    try {
      await favouritesOnly.uncheck();
      await first.press("Space");
      await expect(first).toHaveAttribute("aria-disabled", "true");
      await favouritesOnly.check();
      await first.focus();
    } finally {
      saveGate.resolve();
    }
    await expect(
      page.getByRole("heading", { name: "No matching activities" }),
    ).toBeVisible();
    await expect(favouritesOnly).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Export filtered CSV" }),
    ).toBeDisabled();
  } finally {
    await request.put(favouritePath, {
      data: { favourite: activity.favourite },
    });
  }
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
      "Sign in to Garmin first",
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

test("Running shows older imports and refreshes after a fast sync", async ({
  page,
  request,
}) => {
  const status = await (await request.get("/api/status")).json();
  const running = await (
    await request.get("/api/dashboard?source=demo&sport=running&timeframe=all")
  ).json();
  const emptyRunning = {
    ...running,
    activities: [],
    fastest_sessions: [],
  };
  let synced = false;
  await page.route("**/api/status", (route) =>
    route.fulfill({
      json: {
        ...status,
        live_count: running.activities.length,
        last_sync: synced ? "2026-12-08T12:05:00Z" : "2026-12-08T12:00:00Z",
      },
    }),
  );
  await page.route("**/api/dashboard?source=live&**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("sport") !== "running") return route.continue();
    await route.fulfill({
      json: synced || query.get("timeframe") === "all" ? running : emptyRunning,
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "My Garmin", exact: true }).click();
  await page.getByRole("button", { name: "Running", exact: true }).click();
  const noRuns = page.getByRole("heading", { name: "No runs in this period" });
  await expect(noRuns).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up Garmin" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Show all time" }).click();
  await expect(page.getByLabel("Date range")).toHaveValue("all");
  await expect(page.locator(".activity-name").first()).toBeVisible();

  await page.getByLabel("Date range").selectOption("28");
  await expect(noRuns).toBeVisible();
  synced = true;
  await expect(page.locator(".activity-name").first()).toBeVisible();
  await expect(noRuns).toHaveCount(0);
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

test("motion follows reduced-motion changes without disrupting navigation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator(".activity-name").first()).toBeVisible();
  await page.locator(".activity-name").first().click();
  await expect(page.getByRole("dialog")).toHaveCSS(
    "animation-name",
    "dialog-arrive",
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Running", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Fastest sessions this period" }),
  ).toBeVisible();
  expect(
    await page
      .locator(".page-content")
      .evaluate(
        (element) =>
          element
            .getAnimations({ subtree: true })
            .filter((animation) => animation.playState === "running").length,
      ),
  ).toBe(0);
  await page.locator(".activity-name").first().click();
  await expect(page.getByRole("dialog")).toHaveCSS("animation-name", "none");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.locator(".activity-name").first().click();
  await expect(page.getByRole("dialog")).toHaveCSS(
    "animation-name",
    "dialog-arrive",
  );
});

test("measurement presets and custom units preserve real values across reloads", async ({
  page,
  request,
}) => {
  const original = (await (await request.get("/api/status")).json()).profile;
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("Measurement preset").selectOption("uk");
    await page.getByLabel("Weight (st)", { exact: true }).fill("10.5");
    await page.getByLabel("Height (cm)", { exact: true }).fill("175");
    await page
      .getByLabel("Weekly running goal (mi)", { exact: true })
      .fill("5");
    await page.getByLabel("Speed units", { exact: true }).selectOption("m/s");
    await page
      .getByLabel("Elevation units", { exact: true })
      .selectOption("ft");
    await expect(page.getByLabel("Measurement preset")).toHaveValue("custom");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Your profile has been saved.")).toBeVisible();
    const saved = (await (await request.get("/api/status")).json()).profile;
    expect(saved.weight_kg).toBeCloseTo(66.67807839, 6);
    expect(saved.height_cm).toBe(175);
    expect(saved.weekly_goal_km).toBeCloseTo(8.04672, 6);
    await page.reload();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByLabel("Weight (st)", { exact: true })).toHaveValue(
      "10.5",
    );
    await expect(page.getByLabel("Speed units", { exact: true })).toHaveValue(
      "m/s",
    );
    await page.getByLabel("Measurement preset").selectOption("metric");
    expect(
      Number(
        await page.getByLabel("Weight (kg)", { exact: true }).inputValue(),
      ),
    ).toBeCloseTo(saved.weight_kg, 3);
    await page.getByLabel("Measurement preset").selectOption("imperial");
    expect(
      Number(
        await page.getByLabel("Weight (lb)", { exact: true }).inputValue(),
      ),
    ).toBeCloseTo(147, 3);
    expect(
      Number(
        await page.getByLabel("Height (in)", { exact: true }).inputValue(),
      ),
    ).toBeCloseTo(175 / 2.54, 3);
    await page.getByRole("button", { name: "Football", exact: true }).click();
    await expect(
      page.locator(".stat").filter({ hasText: "Maximum speed" }).first(),
    ).toContainText("m/s");
    await page
      .getByRole("button", { name: "Health & recovery", exact: true })
      .click();
    await expect(
      page.locator(".health-chart").filter({ hasText: "Weight over time" }),
    ).toContainText("st");
  } finally {
    await request.put("/api/profile", { data: original });
  }
});

test("global timezone suggestions and compact hover explanations", async ({
  page,
  request,
}) => {
  const original = (await (await request.get("/api/status")).json()).profile;
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(
      page.locator("#timezone-options option[value='Asia/Kolkata']"),
    ).toHaveCount(1);
    await page.getByLabel("Timezone", { exact: true }).fill("Asia/Kolkata");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Your profile has been saved.")).toBeVisible();
    expect(
      (await (await request.get("/api/status")).json()).profile.timezone,
    ).toBe("Asia/Kolkata");
    await page
      .getByRole("button", { name: "Health & recovery", exact: true })
      .click();
    const info = page.getByRole("button", {
      name: "About avg overnight hrv",
      exact: true,
    });
    await info.hover();
    await expect(page.getByRole("tooltip")).toContainText(
      "variation in time between heartbeats",
    );
    const bounds = await page.getByRole("tooltip").boundingBox();
    expect(bounds!.width).toBeLessThanOrEqual(264);
    await page.mouse.move(0, 0);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await info.focus();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await page.getByRole("button", { name: "Analysis", exact: true }).click();
    await page
      .getByRole("button", { name: "About Cumulative distance", exact: true })
      .hover();
    await expect(page.getByRole("tooltip")).toContainText("running total");
  } finally {
    await request.put("/api/profile", { data: original });
  }
});

test("upcoming race counts profile calendar days and displays the planned distance goal", async ({
  page,
  request,
}) => {
  await page.clock.install();
  const initial = await (await request.get("/api/races?source=live")).json();
  const status = await (await request.get("/api/status")).json();
  const raceDay = new Date(`${status.today}T00:00:00Z`);
  raceDay.setUTCDate(raceDay.getUTCDate() + 10);
  const upcoming = raceDay.toISOString().slice(0, 10);
  let profileToday = status.today;
  await page.route("**/api/status", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      response,
      json: {
        ...data,
        today: profileToday,
        profile: { ...data.profile, units: "metric" },
      },
    });
  });
  try {
    await request.delete("/api/planned-race");
    await request.put("/api/race-goals/10k", { data: { time_seconds: 3000 } });
    await page.goto("/");
    await page
      .getByRole("button", { name: "Race centre", exact: true })
      .click();
    const card = page.getByRole("region", { name: "Upcoming race" });
    await expect(card).toContainText("Switch to My Garmin to plan a race.");
    await page.getByRole("button", { name: "My Garmin" }).click();
    await card.getByRole("button", { name: "Plan a race" }).click();
    await card.getByLabel("Planned race name").fill("Harbour 10K");
    await card.getByLabel("Planned race date").fill(upcoming);
    await card.getByLabel("Planned race distance").selectOption("10k");
    await page.getByRole("button", { name: "Previous period" }).click();
    await expect(card.getByLabel("Planned race name")).toHaveValue(
      "Harbour 10K",
    );
    await expect(card.getByLabel("Planned race date")).toHaveValue(upcoming);
    await expect(card.getByLabel("Planned race distance")).toHaveValue("10k");
    const currentEnd = await page.getByLabel("Period end date").inputValue();
    const saveGate = Promise.withResolvers<void>();
    await page.route("**/api/planned-race", async (route) => {
      await saveGate.promise;
      await route.continue();
    });
    try {
      await card.getByRole("button", { name: "Save planned race" }).click();
      const periodLoaded = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          url.pathname === "/api/races" &&
          url.searchParams.get("source") === "live" &&
          url.searchParams.get("end") !== currentEnd
        );
      });
      await page.getByRole("button", { name: "Previous period" }).click();
      expect((await periodLoaded).ok()).toBeTruthy();
      await expect(
        card.getByRole("button", { name: "Save planned race" }),
      ).toBeDisabled();
    } finally {
      saveGate.resolve();
    }
    await expect(card).toContainText("10 days to go");
    await expect(card).toContainText("Goal pace 5:00 /km");
    await expect(
      page.getByRole("heading", { name: "5K prediction history" }),
    ).toBeVisible();

    await page.reload();
    await page
      .getByRole("button", { name: "Race centre", exact: true })
      .click();
    await expect(
      card.getByRole("heading", { name: "Harbour 10K" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Previous period" }).click();
    await expect(card).toContainText("10 days to go");
    await card.getByRole("button", { name: "Edit planned race" }).click();
    await card.getByLabel("Planned race name").fill("Updated harbour race");
    await card.getByRole("button", { name: "Save planned race" }).click();
    await expect(
      card.getByRole("heading", { name: "Updated harbour race" }),
    ).toBeVisible();

    profileToday = upcoming;
    await page.clock.runFor(3100);
    await expect(card).toContainText("Race day");
    raceDay.setUTCDate(raceDay.getUTCDate() + 1);
    profileToday = raceDay.toISOString().slice(0, 10);
    await page.clock.runFor(3100);
    await expect(card).toContainText("Race date passed");
    await card.getByRole("button", { name: "Edit planned race" }).click();
    await card.getByLabel("Planned race name").fill("Corrected harbour race");
    await card.getByRole("button", { name: "Save planned race" }).click();
    await expect(
      card.getByRole("heading", { name: "Corrected harbour race" }),
    ).toBeVisible();
    await expect(card).toContainText("Race date passed");
    await card.getByRole("button", { name: "Remove planned race" }).click();
    await expect(card).toContainText("Race plan removed.");
    const races = await (await request.get("/api/races?source=live")).json();
    expect(races.planned_race).toBeNull();
    expect(races.results).toEqual(initial.results);
  } finally {
    if (initial.planned_race)
      await request.put("/api/planned-race", { data: initial.planned_race });
    else await request.delete("/api/planned-race");
    if (initial.goals["10k"])
      await request.put("/api/race-goals/10k", {
        data: { time_seconds: initial.goals["10k"] },
      });
    else await request.delete("/api/race-goals/10k");
  }
});

test("race centre shows prediction history and keeps official results local", async ({
  page,
  request,
}) => {
  const resultIds: string[] = [];
  const originalGoal = (
    await (await request.get("/api/races?source=live")).json()
  ).goals["10k"];
  try {
    await page.goto("/");
    await page
      .getByRole("button", { name: "Race centre", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "5K prediction history" }),
    ).toBeVisible();
    await expect(
      page.getByText("Illustrative park 5K", { exact: true }).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "10K", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "10K prediction history" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Save goal", exact: true }),
    ).toBeDisabled();
    await page.screenshot({
      path: "../data/qa/races-desktop.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: "../data/qa/races-mobile.png",
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole("button", { name: "My Garmin", exact: true }).click();
    await expect(
      page.getByText("No Garmin prediction recorded").first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "10K", exact: true }).click();
    await page
      .getByLabel("Target finish time", { exact: true })
      .fill("00:45:00");
    await page.getByRole("button", { name: "Save goal", exact: true }).click();
    await expect(
      page.getByText("Race goal saved.", { exact: true }),
    ).toBeVisible();
    await page.getByLabel("Race name", { exact: true }).fill("=Synthetic 10K");
    await page.getByLabel("Race distance", { exact: true }).selectOption("10k");
    await page
      .getByLabel("Official finish time", { exact: true })
      .fill("00:47:30");
    await page
      .getByLabel("Notes (optional)", { exact: true })
      .fill("<script>synthetic</script>");
    await page
      .getByRole("button", { name: "Save race result", exact: true })
      .click();
    await expect(
      page.getByText("Official race result saved locally.", { exact: true }),
    ).toBeVisible();
    const saved = (
      await (await request.get("/api/races?source=live")).json()
    ).results.find((r: { name: string }) => r.name === "=Synthetic 10K");
    resultIds.push(saved.id);
    expect(saved.time_seconds).toBe(2850);
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await page
      .getByRole("button", { name: "Race centre", exact: true })
      .click();
    const row = page.getByRole("row").filter({ hasText: "=Synthetic 10K" });
    await expect(row).toContainText("0:47:30");
    await row.getByRole("button", { name: "Edit", exact: true }).click();
    await page
      .getByLabel("Official finish time", { exact: true })
      .fill("00:46:30");
    await page
      .getByRole("button", { name: "Update race result", exact: true })
      .click();
    await expect(row).toContainText("0:46:30");
    const downloadEvent = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Export race log", exact: true })
      .click();
    const stream = await (await downloadEvent).createReadStream();
    let csv = "";
    for await (const chunk of stream!) csv += chunk.toString();
    expect(csv).toContain("'=Synthetic");
    await row.getByRole("button", { name: "Delete", exact: true }).click();
    await row
      .getByRole("button", { name: "Confirm delete", exact: true })
      .click();
    await expect(row).toHaveCount(0);
  } finally {
    for (const id of resultIds) await request.delete(`/api/races/${id}`);
    if (originalGoal)
      await request.put("/api/race-goals/10k", {
        data: { time_seconds: originalGoal },
      });
    else await request.delete("/api/race-goals/10k");
  }
});

test("race distance controls switch charts and preserve independent goals", async ({ page, request }) => {
  const original = (await (await request.get("/api/races?source=live")).json()).goals;
  const entries = [ ["5k", "5K", "00:22:00"], ["10k", "10K", "00:46:00"], ["half", "Half marathon", "01:45:00"], ["marathon", "Marathon", "03:50:00"] ];
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "My Garmin", exact: true }).click();
    await page.getByRole("button", { name: "Race centre", exact: true }).click();
    const controls = page.getByRole("group", { name: "Prediction and goal distance" });
    for (const [key, label, time] of entries) {
      await controls.getByRole("button", { name: label, exact: true }).click();
      await expect(page.getByRole("heading", { name: `${label} prediction history` })).toBeVisible();
      await expect(page.getByRole("heading", { name: `${label} finish-time goal`, exact: true })).toBeVisible();
      await expect(page.getByLabel("Goal race distance")).toHaveValue(key);
      await page.getByLabel("Target finish time", { exact: true }).fill(time);
      const saved = page.waitForResponse((r) => r.url().endsWith(`/api/race-goals/${key}`) && r.request().method() === "PUT");
      await page.getByRole("button", { name: "Save goal", exact: true }).click();
      expect((await saved).status()).toBe(200);
      await expect(page.getByRole("button", { name: "Save goal", exact: true })).toBeEnabled();
    }
    await page.reload();
    await page.getByRole("button", { name: "Race centre", exact: true }).click();
    await expect(page.getByLabel("Goal race distance")).toHaveValue("marathon");
    for (const [key, label, time] of entries) {
      await page.getByLabel("Goal race distance").selectOption(key);
      await expect(page.getByRole("heading", { name: `${label} prediction history` })).toBeVisible();
      await expect(page.getByLabel("Target finish time", { exact: true })).toHaveValue(time.replace(/^00:/, "0:").replace(/^01:/, "1:").replace(/^03:/, "3:"));
    }
  } finally {
    for (const [key] of entries) {
      if (original[key]) await request.put(`/api/race-goals/${key}`, { data: { time_seconds: original[key] } });
      else await request.delete(`/api/race-goals/${key}`);
    }
  }
});

test("Garmin disconnect confirmation, cancellation and retained data", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("button", { name: "Disconnect Garmin", exact: true })
    .click();
  const confirmation = page.getByRole("group", {
    name: "Confirm Garmin disconnect",
  });
  await expect(confirmation).toBeVisible();
  await confirmation
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(confirmation).not.toBeVisible();
  await page
    .getByRole("button", { name: "Disconnect Garmin", exact: true })
    .click();
  await confirmation
    .getByRole("button", { name: "Confirm disconnect", exact: true })
    .click();
  await expect(
    page.getByText(
      "Garmin access disabled. Imported fitness data has been kept.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Check connection", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(page.getByText("Total distance", { exact: true })).toBeVisible();
});
