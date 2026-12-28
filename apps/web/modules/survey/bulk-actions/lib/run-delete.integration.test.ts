import { beforeEach, describe, expect, test, vi } from "vitest";
import { prisma } from "@formbricks/database";
import { queueAuditEventWithoutRequest } from "@/modules/ee/audit-logs/lib/handler";
import { seedRunnerFixture } from "./runner-fixture";

vi.mock("@/modules/ee/audit-logs/lib/handler", () => ({
  queueAuditEvent: vi.fn(() => Promise.reject(new Error("no request"))),
  queueAuditEventWithoutRequest: vi.fn(() => Promise.resolve()),
}));

let fixture: Awaited<ReturnType<typeof seedRunnerFixture>>;

const linkCreatives = (surveyId: string, count: number, archivedAt: Date | null = null) =>
  prisma.creative.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      name: `Tab ${String(index).padStart(2, "0")}`,
      type: "feedbackButton" as const,
      status: "inProgress" as const,
      workspaceId: fixture.workspaceId,
      surveyId,
      archivedAt,
      content: {},
      styling: {},
    })),
  });

beforeEach(async () => {
  fixture = await seedRunnerFixture();
  vi.mocked(queueAuditEventWithoutRequest).mockClear();
});

describe("bulk delete", () => {
  test("deletes surveys with their responses, and still names them in the result", async () => {
    const surveyIds = await fixture.createSurveys([{ name: "One" }, { name: "Two", archivedAt: new Date() }]);
    await prisma.response.create({ data: { surveyId: surveyIds[0], finished: true, data: {} } });

    const items = await fixture.work(await fixture.start("delete", surveyIds));

    expect(items.map(({ surveyName, outcome }) => [surveyName, outcome])).toEqual([
      ["One", "succeeded"],
      ["Two", "succeeded"],
    ]);
    expect(await prisma.survey.count({ where: { id: { in: surveyIds } } })).toBe(0);
    expect(await prisma.response.count({ where: { surveyId: { in: surveyIds } } })).toBe(0);
  });

  test("keeps a survey that creatives open, and names the first 10 with the total", async () => {
    const [survey] = await fixture.createSurveys([{ name: "Opened by creatives" }]);
    await linkCreatives(survey, 12);

    const [item] = await fixture.work(await fixture.start("delete", [survey]));

    expect(item).toMatchObject({
      outcome: "failed",
      reason: "linked_creatives",
      blockers: {
        names: Array.from({ length: 10 }, (_, index) => `Tab ${String(index).padStart(2, "0")}`),
        total: 12,
      },
    });
    expect(await prisma.survey.count({ where: { id: survey } })).toBe(1);
  });

  test("records the archived creatives that a delete unlinks", async () => {
    const [survey] = await fixture.createSurveys([{}]);
    await linkCreatives(survey, 1, new Date());

    await fixture.work(await fixture.start("delete", [survey]));

    const records = vi.mocked(queueAuditEventWithoutRequest).mock.calls.map(([event]) => event);
    expect(records).toHaveLength(2);
    expect(records.map(({ targetType, action, status }) => [targetType, action, status])).toEqual(
      expect.arrayContaining([
        ["creative", "updated", "success"],
        ["survey", "deleted", "success"],
      ])
    );
  });
});
