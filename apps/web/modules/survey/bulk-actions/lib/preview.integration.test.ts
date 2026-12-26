import { beforeEach, describe, expect, test } from "vitest";
import { prisma } from "@formbricks/database";
import { getBulkActionPreview } from "./preview";
import { seedRunnerFixture } from "./runner-fixture";

let fixture: Awaited<ReturnType<typeof seedRunnerFixture>>;

beforeEach(async () => {
  fixture = await seedRunnerFixture();
});

const DAY_MS = 24 * 60 * 60_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

const preview = (surveyIds: string[], overrides: { includeCreatives?: boolean; hidden?: string } = {}) =>
  getBulkActionPreview({
    organizationId: fixture.organizationId,
    workspaceId: fixture.workspaceId,
    surveyIds,
    visibleWhere: overrides.hidden ? { id: { not: overrides.hidden } } : {},
    includeCreatives: overrides.includeCreatives ?? true,
  });

const createCreative = (surveyId: string, name: string, archivedAt: Date | null = null) =>
  prisma.creative.create({
    data: {
      name,
      type: "feedbackButton",
      status: "inProgress",
      workspaceId: fixture.workspaceId,
      surveyId,
      archivedAt,
      content: {},
      styling: {},
    },
  });

const exempt = (surveyId: string, entity: "surveys" | "responses", until: Date, revokedAt?: Date) =>
  prisma.retentionExemption.create({
    data: { organizationId: fixture.organizationId, surveyId, entity, until, revokedAt, reason: "Audit" },
  });

describe("getBulkActionPreview", () => {
  test("gives each visible survey its creatives and the end of its longest exemption", async () => {
    const [first, second, hidden] = await fixture.createSurveys([{}, {}, {}]);
    await createCreative(first, "Homepage tab");
    await createCreative(first, "Archived tab", new Date());
    await createCreative(hidden, "Hidden tab");
    const end = inDays(90);
    await exempt(first, "surveys", inDays(30));
    await exempt(first, "responses", end);
    await exempt(second, "surveys", inDays(-1));
    await exempt(second, "surveys", inDays(30), new Date());

    const surveys = await preview([first, second, hidden], { hidden });

    expect(surveys).toEqual([
      {
        surveyId: first,
        creativeCount: 1,
        creatives: [{ id: expect.any(String), name: "Homepage tab" }],
        retentionExemptUntil: end.toISOString(),
      },
      { surveyId: second, creativeCount: 0, creatives: [], retentionExemptUntil: null },
    ]);
  });

  test("tells a user without Creatives access nothing about creatives", async () => {
    const [survey] = await fixture.createSurveys([{}]);
    await createCreative(survey, "Homepage tab");

    expect(await preview([survey], { includeCreatives: false })).toEqual([
      { surveyId: survey, creativeCount: 0, creatives: [], retentionExemptUntil: null },
    ]);
  });
});
