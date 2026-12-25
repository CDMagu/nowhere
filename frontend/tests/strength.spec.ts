import type { StrengthData, Workout } from "../src/strengthData";
import { test, expect } from "@playwright/test";

test("strength heatmap shares counts with keyboard drill-down and workout details", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Strength", exact: true }).click();
  const map = page.getByRole("region", { name: "Muscle heatmap" });
  const quads = map.getByRole("button", { name: "Quadriceps 4", exact: true });
  await expect(quads).toBeVisible();
  await quads.focus();
  await page.keyboard.press("Enter");
  await expect(quads).toHaveAttribute("aria-pressed", "true");
  const panel = map.getByRole("complementary", {
    name: "Quadriceps breakdown",
  });
  await expect(panel.getByText("4 primary · 0 secondary sets")).toBeVisible();
  await expect(
    panel.getByRole("button", {
      name: /Barbell Back Squat · Full-body strength/,
    }),
  ).toHaveCount(4);

  await page.getByRole("checkbox", { name: "Warm-up", exact: true }).check();
  await expect(
    map.getByRole("button", { name: "Quadriceps 8", exact: true }),
  ).toBeVisible();
  await expect(panel.getByText("8 primary · 0 secondary sets")).toBeVisible();
  await expect(map.getByText(/4 warm-up/)).toBeVisible();
  await page.getByRole("checkbox", { name: "Compare previous period" }).check();
  await expect(
    map.getByRole("region", { name: "Previous period" }),
  ).toBeVisible();
  await expect(
    map.getByText("4 of 4 workouts have sets", { exact: false }),
  ).toHaveCount(2);
  await page.getByRole("checkbox", { name: "Sets per week" }).check();
  await expect(map.getByText("2.0 sets per week")).toBeVisible();

  await panel
    .getByRole("button", { name: /Barbell Back Squat · Full-body strength/ })
    .first()
    .click();
  const detail = page.getByRole("dialog", { name: "Full-body strength" });
  await expect(
    detail.getByRole("heading", { name: "Workout sets" }),
  ).toBeVisible();
  await expect(detail.locator(".strength-sets > li").first()).toBeFocused();
  await detail.getByRole("button", { name: "Close dialog" }).click();

  await panel.getByRole("button", { name: "View progression" }).first().click();
  const progression = page.locator("#strength-progression");
  await expect(progression.getByLabel("Exercise variant")).toHaveValue(
    "SQUAT:BARBELL_BACK_SQUAT",
  );
  await expect(
    progression
      .getByRole("region", { name: "Previous included workout" })
      .getByRole("button"),
  ).toHaveCount(2);
  await progression.getByLabel("Rep count").selectOption("5");
  await expect(
    progression.getByRole("heading", { name: "Period best" }),
  ).toBeVisible();
  await expect(
    progression.getByRole("button", { name: /60\.0 kg/ }).first(),
  ).toBeVisible();
});

test("exercise progression links use the original workout set number", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Strength", exact: true }).click();
  const progression = page.locator("#strength-progression");
  await progression
    .getByLabel("Exercise variant")
    .selectOption("BENCH_PRESS:BARBELL_BENCH_PRESS");
  await progression
    .getByRole("region", { name: "Latest included workout" })
    .getByRole("button", { name: /^Set 3 ·.*45 kg.*Total load/ })
    .click();
  await expect(
    page.getByRole("dialog").locator(".strength-sets > li").nth(2),
  ).toBeFocused();
});

test("strength workout is usable from the activity log on a small screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Activities", exact: true }).click();
  await page.getByLabel("Filter sport").selectOption("strength");
  await page.getByText("Full-body strength", { exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Full-body strength" });
  await expect(dialog.getByText("45m", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Front", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Back", { exact: true })).toBeVisible();
  await dialog
    .getByRole("button", { name: "Quadriceps 1", exact: true })
    .click();
  await expect(dialog.getByText("1 primary · 0 secondary sets")).toBeVisible();
  await expect(
    dialog.getByRole("heading", { name: "Workout sets" }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await dialog
    .locator(".strength-sets")
    .getByRole("button", { name: "View progression" })
    .first()
    .click();
  const exercise = page
    .locator("#strength-progression")
    .getByLabel("Exercise variant");
  await expect(exercise).toHaveValue("SQUAT:BARBELL_BACK_SQUAT");
  await expect(exercise).toBeFocused();
  await expect(exercise).toBeInViewport();
});

test("weighted holds compare time at the same load", async ({ page }) => {
  await page.route("**/api/strength?source=demo", async (route) => {
    const response = await route.fetch();
    const data: StrengthData = await response.json();
    for (const [index, workout] of data.workouts.entries()) {
      const plank = workout.sets.find((set) => set.exercise === "PLANK:PLANK")!;
      Object.assign(plank, { load: index % 2 ? 15 : 10, load_kind: "added" });
    }
    await route.fulfill({ response, json: data });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Strength", exact: true }).click();
  const progression = page.locator("#strength-progression");
  await progression.getByLabel("Exercise variant").selectOption("PLANK:PLANK");
  const mode = progression.getByLabel("Compare by");
  await expect(mode).toHaveValue("seconds:added:total:10.000");
  await expect(
    progression.getByRole("button", { name: /60 s/ }).first(),
  ).toBeVisible();
  await mode.selectOption("seconds:added:total:15.000");
  await expect(
    progression.getByRole("button", { name: /55 s/ }).first(),
  ).toBeVisible();
});

test("a strength backfill can stop after the current workout", async ({
  page,
}) => {
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const calls: string[] = [];
  await page.route("**/api/strength?source=live", async (route) => {
    const response = await route.fetch({
      url: route.request().url().replace("source=live", "source=demo"),
    });
    const data: StrengthData = await response.json();
    const workouts: Workout[] = data.workouts.slice(0, 2).map((workout) => ({
      ...workout,
      status: calls.some((path) => path.includes(workout.id))
        ? "empty"
        : "pending",
      sets: [],
    }));
    await route.fulfill({ response, json: { ...data, workouts } });
  });
  await page.route("**/api/strength/workouts/*/import", async (route) => {
    calls.push(route.request().url());
    started.resolve();
    await finish.promise;
    await route.fulfill({ json: { status: "empty" } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "My Garmin", exact: true }).click();
  await page.getByRole("button", { name: "Strength", exact: true }).click();
  await page.getByText("Import strength history", { exact: true }).click();
  await page.getByRole("button", { name: "Import sets (2)" }).click();
  try {
    await started.promise;
    await page.getByRole("button", { name: "Stop after this workout" }).click();
  } finally {
    finish.resolve();
  }
  await expect(
    page.getByText(/Stopped after checking 1 workout/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Import sets (1)" }),
  ).toBeEnabled();
  expect(calls).toHaveLength(1);
});

test("changing a workout's sport updates the open Strength workspace", async ({
  page,
  request,
}) => {
  const data: StrengthData = await (
    await request.get("/api/strength?source=demo")
  ).json();
  const workout = data.workouts[0];
  let classified = true;
  await page.route("**/api/strength?source=live", (route) =>
    route.fulfill({ json: { ...data, workouts: classified ? [workout] : [] } }),
  );
  await page.route(
    `**/api/strength/workouts/${workout.id}?source=live`,
    (route) => route.fulfill({ json: workout }),
  );
  await page.route(
    `**/api/activities/${workout.id}?source=live`,
    async (route) => {
      const response = await route.fetch({
        url: route.request().url().replace("source=live", "source=demo"),
      });
      await route.fulfill({ response });
    },
  );
  await page.route(`**/api/activities/${workout.id}/sport`, (route) => {
    classified = false;
    return route.fulfill({ json: { sport: "other" } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "My Garmin", exact: true }).click();
  await page.getByRole("button", { name: "Strength", exact: true }).click();
  const workouts = page
    .getByRole("heading", { name: "Workouts in this period" })
    .locator("..");
  await workouts.getByRole("button", { name: /Full-body strength/ }).click();
  const detail = page.getByRole("dialog", { name: "Full-body strength" });
  await detail.getByLabel("Classify in nowhere").selectOption("other");
  await expect(
    detail.getByRole("heading", { name: "Workout sets" }),
  ).toHaveCount(0);
  await detail.getByRole("button", { name: "Close dialog" }).click();
  await expect(
    workouts.getByText("No strength workouts in this period."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Quadriceps 0", exact: true }),
  ).toBeVisible();
});

test("a failed first-open Garmin import updates the workout and coverage", async ({
  page,
  request,
}) => {
  const data: StrengthData = await (
    await request.get("/api/strength?source=demo")
  ).json();
  const workout = {
    ...data.workouts[0],
    sets: [],
    status: "pending" as Workout["status"],
    message: null as string | null,
  };
  await page.route("**/api/strength?source=live", (route) =>
    route.fulfill({ json: { ...data, workouts: [workout] } }),
  );
  await page.route(
    `**/api/strength/workouts/${workout.id}?source=live`,
    (route) => route.fulfill({ json: workout }),
  );
  await page.route(`**/api/strength/workouts/${workout.id}/import`, (route) => {
    workout.status = "failed";
    workout.message = "Garmin is rate limiting requests.";
    return route.fulfill({ status: 503, json: { detail: workout.message } });
  });
  await page.route(
    `**/api/activities/${workout.id}?source=live`,
    async (route) => {
      const response = await route.fetch({
        url: route.request().url().replace("source=live", "source=demo"),
      });
      await route.fulfill({ response });
    },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "My Garmin", exact: true }).click();
  await page.getByRole("button", { name: "Strength", exact: true }).click();
  await page.getByRole("button", { name: /Full-body strength/ }).click();
  const dialog = page.getByRole("dialog", { name: "Full-body strength" });
  await expect(dialog.getByRole("alert")).toHaveText(
    "Garmin is rate limiting requests.",
  );
  await expect(dialog.getByRole("status")).toContainText(
    "Could not load Garmin sets",
  );
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(
    page.getByText(/0 of 1 workouts have sets.+1 failed/),
  ).toBeVisible();
});

test("changing an exercise replaces an open muscle mapping draft", async ({
  page,
  request,
}) => {
  const data: StrengthData = await (
    await request.get("/api/strength?source=demo")
  ).json();
  const workout = data.workouts[0];
  const [squat, , bench] = workout.sets;
  await page.route("**/api/strength?source=live", (route) =>
    route.fulfill({ json: { ...data, workouts: [workout] } }),
  );
  await page.route(
    `**/api/strength/workouts/${workout.id}?source=live`,
    (route) => route.fulfill({ json: workout }),
  );
  await page.route(
    `**/api/activities/${workout.id}?source=live`,
    async (route) => {
      const response = await route.fetch({
        url: route.request().url().replace("source=live", "source=demo"),
      });
      await route.fulfill({ response });
    },
  );
  await page.route("**/api/strength/mapping?exercise=*", (route) =>
    route.fulfill({ json: { sets: 1, workouts: [] } }),
  );
  await page.route(
    `**/api/strength/workouts/${workout.id}/sets/${squat.id}`,
    (route) => {
      Object.assign(squat, {
        exercise: bench.exercise,
        label: bench.label,
        mapping: bench.mapping,
      });
      return route.fulfill({ json: workout });
    },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "My Garmin", exact: true }).click();
  await page.getByRole("button", { name: "Strength", exact: true }).click();
  await page.getByRole("button", { name: /Full-body strength/ }).click();
  const row = page.getByRole("dialog").locator(".strength-sets > li").first();
  await row.getByRole("button", { name: "Map muscles" }).click();
  await expect(row.getByLabel("Quadriceps")).toHaveValue("primary");
  await row.getByRole("button", { name: "Edit set 1", exact: true }).click();
  await row
    .getByLabel("Exercise", { exact: true })
    .fill("Barbell Bench Press · bench press");
  await row.getByRole("button", { name: "Save set", exact: true }).click();
  await expect(
    row.getByRole("heading", {
      name: "Muscle mapping for Barbell Bench Press",
    }),
  ).toBeVisible();
  await expect(row.getByLabel("Quadriceps")).toHaveValue("");
  await expect(row.getByLabel("Chest")).toHaveValue("primary");
});

test("a nonzero weekly muscle rate never displays as zero", async ({
  page,
}) => {
  await page.route("**/api/strength?source=demo", async (route) => {
    const response = await route.fetch();
    const data: StrengthData = await response.json();
    await route.fulfill({
      response,
      json: { ...data, workouts: data.workouts.slice(0, 1) },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Strength", exact: true }).click();
  await page.getByLabel("Date range").selectOption({ label: "Last year" });
  const map = page.getByRole("region", { name: "Muscle heatmap" });
  await map.getByRole("checkbox", { name: "Compare previous period" }).check();
  await map.getByRole("checkbox", { name: "Sets per week" }).check();
  const current = map.getByRole("region", { name: "Selected period" });
  await expect(
    current.getByRole("button", { name: "Chest <0.1", exact: true }),
  ).toBeVisible();
});
