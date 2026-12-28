import { beforeEach, describe, expect, test, vi } from "vitest";
import { prisma } from "@formbricks/database";
import { queueAuditEventWithoutRequest } from "@/modules/ee/audit-logs/lib/handler";
import { runStatusChange } from "./run-status-change";
import { seedRunnerFixture } from "./runner-fixture";

vi.mock("@/modules/ee/audit-logs/lib/handler", () => ({
  queueAuditEvent: vi.fn(() => Promise.reject(new Error("no request"))),
  queueAuditEventWithoutRequest: vi.fn(() => Promise.resolve()),
}));

let fixture: Awaited<ReturnType<typeof seedRunnerFixture>>;

beforeEach(async () => {
  fixture = await seedRunnerFixture();
  vi.mocked(queueAuditEventWithoutRequest).mockClear();
});

const statusOf = async (id: string) =>
  (await prisma.survey.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;

describe("bulk pause and close", () => {
  test("pauses and closes as the requester, with one audit record per survey", async () => {
    const [active, closed] = await fixture.createSurveys([{ status: "inProgress" }, { status: "completed" }]);

    const paused = await fixture.work(await fixture.start("pause", [active, closed]));

    expect(paused.map(({ outcome }) => outcome)).toEqual(["succeeded", "succeeded"]);
    expect([await statusOf(active), await statusOf(closed)]).toEqual(["paused", "paused"]);
    const records = vi.mocked(queueAuditEventWithoutRequest).mock.calls.map(([event]) => event);
    expect(records).toHaveLength(2);
    for (const surveyId of [active, closed]) {
      expect(records).toContainEqual(
        expect.objectContaining({
          action: "updated",
          targetType: "survey",
          targetId: surveyId,
          userId: fixture.users.editor,
          userType: "user",
          organizationId: fixture.organizationId,
          status: "success",
        })
      );
    }

    const closedItems = await fixture.work(await fixture.start("close", [active]));
    expect(closedItems[0].outcome).toBe("succeeded");
    expect(await statusOf(active)).toBe("completed");
  });

  test("a requester who may only read by now is refused, and the refusal is recorded", async () => {
    const [survey] = await fixture.createSurveys([{}]);

    const [item] = await fixture.work(
      await fixture.start("pause", [survey], { requestedById: fixture.users.viewer })
    );

    expect(item).toMatchObject({ outcome: "failed", reason: "forbidden" });
    expect(await statusOf(survey)).toBe("inProgress");
    expect(queueAuditEventWithoutRequest).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ status: "failure", userId: fixture.users.viewer, targetId: survey })
    );
  });

  test("a requester who cannot see the survey any more is not told it exists", async () => {
    const [survey] = await fixture.createSurveys([{}]);

    const [item] = await fixture.work(
      await fixture.start("pause", [survey], { requestedById: fixture.users.outsider })
    );

    expect(item).toMatchObject({ outcome: "failed", reason: "not_found" });
  });

  test("a survey someone changed at the same moment keeps their change", async () => {
    const [survey] = await fixture.createSurveys([{}]);

    const result = await runStatusChange("paused")({
      surveyId: survey,
      survey: { status: "inProgress", updatedAt: new Date("2020-01-01") },
      bulkActionId: "bulk",
      workspaceId: fixture.workspaceId,
      authentication: { user: { id: fixture.users.editor }, expires: "2099-01-01" },
    });

    expect(result).toEqual({ outcome: "failed", reason: "changed" });
    expect(await statusOf(survey)).toBe("inProgress");
  });
});
