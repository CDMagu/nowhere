import { expect, test } from "@playwright/test";

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`activity rows share sport icons with the sidebar at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.route("**/api/dashboard?*", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      data.activities = [
        {
          id: "icon-run",
          sport: "running",
          type: "soccer",
          name: "Local run icon fixture",
        },
        {
          id: "icon-football",
          sport: "football",
          type: "cardio_training",
          name: "Local match icon fixture",
        },
        {
          id: "icon-strength",
          sport: "strength",
          type: "strength_training",
          name: "Strength icon fixture",
        },
        {
          id: "icon-other",
          sport: "other",
          type: "cardio_training",
          name: "Generic activity icon fixture",
        },
      ].map((activity) => ({
        ...activity,
        start_time: `${data.end}T10:00:00`,
      }));
      await route.fulfill({ response, json: data });
    });

    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(
      nav
        .getByRole("button", { name: "Running", exact: true })
        .locator("svg.lucide-footprints"),
    ).toBeVisible();
    await expect(
      nav
        .getByRole("button", { name: "Football", exact: true })
        .locator("svg.lucide-soccer-ball"),
    ).toBeVisible();
    await nav.getByRole("button", { name: "Activities", exact: true }).click();

    for (const [name, icon] of [
      ["Local run icon fixture", "footprints"],
      ["Local match icon fixture", "soccer-ball"],
      ["Strength icon fixture", "dumbbell"],
      ["Generic activity icon fixture", "activity"],
    ]) {
      const iconElement = page
        .getByRole("button", { name: new RegExp(name) })
        .locator(`.sport-icon svg.lucide-${icon}`);
      await expect(iconElement).toBeVisible();
      await expect(iconElement).toHaveAttribute("aria-hidden", "true");
    }
    await expect(
      page
        .locator("button.activity-name")
        .filter({ hasText: "Local run icon fixture" }),
    ).toHaveAccessibleName(/^Running Local run icon fixture/);
    await expect(
      page
        .locator("button.activity-name")
        .filter({ hasText: "Local match icon fixture" }),
    ).toHaveAccessibleName(/^Football Local match icon fixture/);
  });
}
