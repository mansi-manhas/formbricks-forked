import { beforeEach, describe, expect, test, vi } from "vitest";
import { prisma } from "@formbricks/database";
import { type JobExecutionContext, putJobBackFirst } from "@formbricks/jobs";
import { createSurveys, seedBulkActionFixture } from "./integration-fixture";
import type { TBulkActionItemRunner } from "./item-runners";
import { createBulkActionProcessor } from "./process-bulk-action";
import { createBulkAction } from "./service";
import type { TSurveyBulkActionKind } from "./types";

let fixture: Awaited<ReturnType<typeof seedBulkActionFixture>>;

const context = (overrides: Partial<JobExecutionContext> = {}): JobExecutionContext => ({
  attempt: 1,
  jobId: "job",
  jobName: "survey-bulk-action.process",
  maxAttempts: 3,
  queueName: "survey-bulk-actions",
  isStopping: () => false,
  ...overrides,
});

const start = async (names: string[], action: TSurveyBulkActionKind = "pause") => {
  const surveyIds = await createSurveys(fixture.workspaceId, names);
  const row = await createBulkAction({
    workspaceId: fixture.workspaceId,
    requestedById: fixture.userId,
    action,
    exportFormat: null,
    surveyIds,
    visibleWhere: {},
    writableWhere: {},
  });
  return {
    surveyIds,
    data: { bulkActionId: row!.id, workspaceId: fixture.workspaceId, dispatchCount: row!.dispatchCount },
  };
};

const outcomes = async (bulkActionId: string) =>
  (
    await prisma.surveyBulkActionItem.findMany({
      where: { bulkActionId },
      orderBy: { position: "asc" },
      select: { outcome: true, reason: true },
    })
  ).map(({ outcome, reason }) => (reason ? `${outcome}:${reason}` : outcome));

const read = (id: string) => prisma.surveyBulkAction.findUniqueOrThrow({ where: { id } });

const succeed: TBulkActionItemRunner = () => Promise.resolve({ outcome: "succeeded" });

beforeEach(async () => {
  fixture = await seedBulkActionFixture();
});

describe("bulk action processor", () => {
  test("records every outcome, and one survey's error leaves the others alone", async () => {
    const { surveyIds, data } = await start(["A", "B", "C"]);
    const process = createBulkActionProcessor({
      pause: ({ surveyId }) => {
        if (surveyId === surveyIds[1]) return Promise.reject(new Error("private detail"));
        if (surveyId === surveyIds[2]) return Promise.resolve({ outcome: "failed", reason: "forbidden" });
        return Promise.resolve({ outcome: "succeeded" });
      },
    });

    await process(data, context({ attempt: 3 }));

    expect(await outcomes(data.bulkActionId)).toEqual(["succeeded", "failed:unexpected", "failed:forbidden"]);
    const row = await read(data.bulkActionId);
    expect(row).toMatchObject({ status: "completed", errorCode: null });
    expect(row.startedAt).not.toBeNull();
    expect(row.finishedAt).not.toBeNull();
    expect(row.heartbeatAt).not.toBeNull();
  });

  test("an error is tried again before its survey counts as failed, and only that survey", async () => {
    const { surveyIds, data } = await start(["A", "B"]);
    const runner = vi.fn(succeed);
    runner.mockImplementation(({ surveyId }) =>
      surveyId === surveyIds[1] && runner.mock.calls.length <= 2
        ? Promise.reject(new Error("pool timeout"))
        : Promise.resolve({ outcome: "succeeded" })
    );
    const process = createBulkActionProcessor({ pause: runner });

    await expect(process(data, context())).rejects.toThrow("pool timeout");
    expect(await outcomes(data.bulkActionId)).toEqual(["succeeded", "running"]);
    expect((await read(data.bulkActionId)).status).toBe("running");

    await process(data, context({ attempt: 2 }));
    expect(await outcomes(data.bulkActionId)).toEqual(["succeeded", "succeeded"]);
    expect(runner).toHaveBeenCalledTimes(3);
  });

  test("decides on the survey as it is now: changed status, archived, deleted or moved elsewhere", async () => {
    const { surveyIds, data } = await start(["Draft now", "Archived now", "Gone", "Elsewhere"]);
    await prisma.survey.update({ where: { id: surveyIds[0] }, data: { status: "draft" } });
    await prisma.survey.update({ where: { id: surveyIds[1] }, data: { archivedAt: new Date() } });
    await prisma.survey.delete({ where: { id: surveyIds[2] } });
    await prisma.surveyBulkActionItem.update({
      where: { bulkActionId_surveyId: { bulkActionId: data.bulkActionId, surveyId: surveyIds[3] } },
      data: { surveyId: (await createSurveys(fixture.foreignWorkspaceId, ["Foreign"]))[0] },
    });
    const runner = vi.fn(succeed);

    await createBulkActionProcessor({ pause: runner })(data, context());

    expect(await outcomes(data.bulkActionId)).toEqual([
      "skipped:not_applicable",
      "skipped:already_archived",
      "failed:not_found",
      "failed:not_found",
    ]);
    expect(runner).not.toHaveBeenCalled();
  });

  test("a worker that was replaced starts nothing, and one replaced midway writes nothing more", async () => {
    const { data } = await start(["A", "B"]);
    const runner = vi.fn(succeed);
    await createBulkActionProcessor({ pause: runner })({ ...data, dispatchCount: 7 }, context());
    expect(runner).not.toHaveBeenCalled();
    expect((await read(data.bulkActionId)).status).toBe("queued");

    await createBulkActionProcessor({
      pause: async () => {
        await prisma.surveyBulkAction.update({
          where: { id: data.bulkActionId },
          data: { dispatchCount: 1 },
        });
        return { outcome: "succeeded" };
      },
    })(data, context());

    expect(await outcomes(data.bulkActionId)).not.toContain("succeeded");
    expect((await read(data.bulkActionId)).status).toBe("running");
  });

  test("a resumed action skips finished surveys and counts one already changed as done", async () => {
    const { surveyIds, data } = await start(["Done", "Changed before the crash", "Untouched"]);
    await prisma.surveyBulkAction.update({
      where: { id: data.bulkActionId },
      data: { status: "running", dispatchCount: 1, startedAt: new Date("2026-01-01") },
    });
    const setItem = (index: number, outcome: "succeeded" | "running") =>
      prisma.surveyBulkActionItem.update({
        where: { bulkActionId_surveyId: { bulkActionId: data.bulkActionId, surveyId: surveyIds[index] } },
        data: { outcome },
      });
    await setItem(0, "succeeded");
    await setItem(1, "running");
    await prisma.survey.update({ where: { id: surveyIds[1] }, data: { status: "paused" } });
    const runner = vi.fn(succeed);

    await createBulkActionProcessor({ pause: runner })({ ...data, dispatchCount: 1 }, context());

    expect(await outcomes(data.bulkActionId)).toEqual(["succeeded", "succeeded", "succeeded"]);
    expect(runner.mock.calls.map(([item]) => item.surveyId)).toEqual([surveyIds[2]]);
    expect((await read(data.bulkActionId)).startedAt).toEqual(new Date("2026-01-01"));
  });

  test("a delete that went through before the crash is done, not missing", async () => {
    const { surveyIds, data } = await start(["Deleted before the crash"], "delete");
    await prisma.surveyBulkActionItem.updateMany({
      where: { bulkActionId: data.bulkActionId },
      data: { outcome: "running" },
    });
    await prisma.survey.delete({ where: { id: surveyIds[0] } });

    await createBulkActionProcessor({ delete: succeed })(data, context());

    expect(await outcomes(data.bulkActionId)).toEqual(["succeeded"]);
  });

  test("a process that is stopping finishes what it holds and hands over the rest", async () => {
    const { data } = await start(["A", "B", "C", "D", "E", "F", "G"]);
    let stopping = false;
    const process = createBulkActionProcessor({
      pause: () => {
        stopping = true;
        return Promise.resolve({ outcome: "succeeded" });
      },
    });

    const result = await process(data, context({ isStopping: () => stopping }));

    expect(result).toEqual(putJobBackFirst());
    const after = await outcomes(data.bulkActionId);
    expect(after.filter((outcome) => outcome === "succeeded").length).toBeLessThanOrEqual(5);
    expect(after).toContain("pending");
    expect(after).not.toContain("running");
    expect((await read(data.bulkActionId)).status).toBe("running");

    stopping = false;
    await createBulkActionProcessor({ pause: succeed })(data, context());
    expect(new Set(await outcomes(data.bulkActionId))).toEqual(new Set(["succeeded"]));
  });

  test("an action whose requester is gone changes nothing more", async () => {
    const { data } = await start(["A"]);
    await prisma.user.delete({ where: { id: fixture.userId } });
    const runner = vi.fn(succeed);

    await createBulkActionProcessor({ pause: runner })(data, context());

    expect(runner).not.toHaveBeenCalled();
    expect(await outcomes(data.bulkActionId)).toEqual(["failed:interrupted"]);
    expect(await read(data.bulkActionId)).toMatchObject({ status: "failed", errorCode: "requester_gone" });
  });
});
