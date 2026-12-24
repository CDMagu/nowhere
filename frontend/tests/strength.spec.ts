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
  await progression.getByLabel("Rep count").selectOption("5");
  await expect(
    progression.getByRole("heading", { name: "Period best" }),
  ).toBeVisible();
  await expect(
    progression.getByRole("button", { name: /60\.0 kg/ }).first(),
  ).toBeVisible();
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
});
