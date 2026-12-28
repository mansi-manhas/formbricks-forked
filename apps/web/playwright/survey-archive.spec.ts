import { expect } from "@playwright/test";
import { test } from "./lib/fixtures";
import { clickUntilVisible } from "./utils/click-until";
import { seedPublishedSurvey } from "./utils/seed";
import { setTableToggle, tableRow } from "./utils/table-toolbar";

test.describe("Survey archive @slow", () => {
  test("archives an in-progress survey, filters, restores, then deletes it forever", async ({
    page,
    users,
  }) => {
    const timestamp = Date.now();
    const email = `archive-${timestamp}@example.com`;
    const surveyName = `Archive Me ${timestamp}`;
    const user = await users.create({
      email,
      name: `archive-${timestamp}`,
      workspaceName: "Archive Workspace",
      skipSurveySeed: true,
    });
    const { workspaceId } = user;
    if (!workspaceId) throw new Error("Workspace not seeded for the test user");

    // The only survey in the list, so assertions stay deterministic.
    await seedPublishedSurvey({ workspaceId, userId: user.id, name: surveyName, elements: "none" });

    await user.login();
    await page.goto(`/workspaces/${workspaceId}/surveys`);
    await expect(page.getByText(surveyName, { exact: true })).toBeVisible({ timeout: 10000 });

    // Archive an in-progress survey → hard warning with "Stop and archive".
    await clickUntilVisible(page.getByTestId("survey-dropdown-trigger"), page.getByRole("menu"));
    await page.getByTestId("archive-survey").click();
    await page.getByRole("dialog").getByRole("button", { name: "Stop and archive", exact: true }).click();

    await expect(page.getByText("Survey archived", { exact: true })).toBeVisible();
    // Hidden from the default list. The workspace now holds nothing but this archived survey, so the
    // toolbar has to stay put instead of falling back to the "create your first survey" onboarding.
    await expect(page.getByText(surveyName, { exact: true })).toBeHidden();

    // Show archived, in the gear, brings archived surveys back next to the live ones.
    await setTableToggle(page, "Show archived", true);
    await expect(page).toHaveURL(/filter%5Barchived%5D%5Bin%5D=true/);
    await expect(page.getByText(surveyName, { exact: true })).toBeVisible();

    // Archived card exposes only Restore and Delete.
    await page.locator("[data-testid='survey-dropdown-trigger']").click();
    await expect(page.getByTestId("restore-survey")).toBeVisible();
    await expect(page.getByTestId("delete-survey-forever")).toBeVisible();
    await expect(page.getByTestId("archive-survey")).toHaveCount(0);
    await expect(page.getByTestId("duplicate-survey")).toHaveCount(0);

    // Restore → the survey is live again, so it stays in the list once Show archived is off.
    await page.getByTestId("restore-survey").click();
    await expect(page.getByText("Survey restored", { exact: true })).toBeVisible();
    await setTableToggle(page, "Show archived", false);
    await expect(page.getByText(surveyName, { exact: true })).toBeVisible();

    // Archive again, then permanently delete it from the archived view.
    // The restored survey is paused now (archiving an in-progress survey pauses it, and restore keeps
    // the status), so this time the soft "Archive" confirm is shown instead of "Stop and archive".
    await page.locator("[data-testid='survey-dropdown-trigger']").click();
    await page.getByTestId("archive-survey").click();
    await page.getByRole("dialog").getByRole("button", { name: "Archive", exact: true }).click();
    await expect(page.getByText("Survey archived", { exact: true })).toBeVisible();

    await expect(page.getByText(surveyName, { exact: true })).toBeHidden();
    await setTableToggle(page, "Show archived", true);
    // Wait for the refetched row, so the menu opens on the row that stays rather than one replaced.
    await expect(tableRow(page, "survey-list-table", surveyName).getByText("Archived")).toBeVisible();

    await page.locator("[data-testid='survey-dropdown-trigger']").click();
    await page.getByTestId("delete-survey-forever").click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete survey", exact: true }).click();

    // The permanent delete runs a cascading transaction and can take several seconds, so allow
    // extra time for the success toast (which only fires once the request resolves).
    await expect(page.getByText("Survey deleted successfully", { exact: true })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByText(surveyName, { exact: true })).toBeHidden();
  });

  test("pauses selected surveys together, and keeps the result until it is dismissed", async ({
    page,
    users,
  }) => {
    const user = await users.create({ workspaceName: "Bulk Workspace", skipSurveySeed: true });
    const { workspaceId } = user;
    if (!workspaceId) throw new Error("Workspace not seeded for the test user");
    const survey = { workspaceId, userId: user.id };
    await seedPublishedSurvey({ ...survey, name: "Active one" });
    await seedPublishedSurvey({ ...survey, name: "Active two" });
    await seedPublishedSurvey({ ...survey, name: "Paused already", status: "paused" });

    await user.login();
    await page.goto(`/workspaces/${workspaceId}/surveys`);
    await expect(page.getByText("Active one", { exact: true })).toBeVisible();

    // Checking a survey selects it and leaves the list open.
    const bar = page.getByTestId("survey-bulk-action-bar");
    await clickUntilVisible(page.getByRole("checkbox", { name: "Select Active one", exact: true }), bar);
    await expect(bar).toContainText("1 survey selected");
    await expect(page).toHaveURL(/\/surveys(\?.*)?$/);

    await page.getByRole("checkbox", { name: "Select all loaded surveys", exact: true }).click();
    await expect(bar).toContainText("3 surveys selected");
    await bar.getByRole("button", { name: "Pause", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("1 survey will be skipped");
    await dialog.getByRole("button", { name: "Pause 2 surveys", exact: true }).click();
    await expect(dialog).toBeHidden();

    // Leaving the page does not stop the action or lose its result.
    await page.reload();
    const result = page.getByTestId("survey-bulk-action-result");
    await expect(result).toContainText("2 surveys paused · 1 skipped", { timeout: 30_000 });
    await expect(tableRow(page, "survey-list-table", "Active one")).toContainText("Paused");
    await expect(tableRow(page, "survey-list-table", "Active two")).toContainText("Paused");

    await result.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(result).toBeHidden();
    await page.reload();
    await expect(page.getByText("Active one", { exact: true })).toBeVisible();
    await expect(result).toBeHidden();
  });
});
