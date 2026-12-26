import { beforeEach, describe, expect, test, vi } from "vitest";
import { prisma } from "@formbricks/database";
import { enqueueSurveyBulkActionJob } from "@formbricks/jobs";
import { createSurveys, seedBulkActionFixture } from "./integration-fixture";
import { reconcileBulkActions } from "./reconcile-bulk-actions";
import { createBulkAction } from "./service";
import type { TSurveyBulkActionStatus } from "./types";

vi.mock("@formbricks/jobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@formbricks/jobs")>()),
  enqueueSurveyBulkActionJob: vi.fn(),
}));
vi.mock("@/lib/jobs/config", () => ({ getJobsQueueingConfig: () => ({ enabled: true }) }));
vi.mock("@/lib/upgrade/compatibility", () => ({ isNewReleaseWorkEnabled: () => Promise.resolve(true) }));

let fixture: Awaited<ReturnType<typeof seedBulkActionFixture>>;
let surveyIds: string[];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ago = (ms: number) => new Date(Date.now() - ms);

/** A heartbeat moves `updatedAt` with it, which Prisma would otherwise set to now. */
const start = async (
  data: {
    status?: TSurveyBulkActionStatus;
    requestedById?: string | null;
    dispatchCount?: number;
    heartbeatAt?: Date;
    finishedAt?: Date;
    dismissedAt?: Date;
  },
  updatedAt: Date | undefined = data.heartbeatAt
): Promise<string> => {
  const row = await createBulkAction({
    workspaceId: fixture.workspaceId,
    requestedById: fixture.userId,
    action: "pause",
    exportFormat: null,
    surveyIds,
    visibleWhere: {},
    writableWhere: {},
  });
  await prisma.surveyBulkAction.update({ where: { id: row!.id }, data });
  if (updatedAt) {
    await prisma.$executeRaw`UPDATE "SurveyBulkAction" SET "updated_at" = ${updatedAt} WHERE "id" = ${row!.id}`;
  }
  return row!.id;
};

const read = (id: string) =>
  prisma.surveyBulkAction.findUnique({
    where: { id },
    select: { status: true, dispatchCount: true, errorCode: true },
  });

beforeEach(async () => {
  vi.mocked(enqueueSurveyBulkActionJob).mockReset();
  fixture = await seedBulkActionFixture();
  surveyIds = await createSurveys(fixture.workspaceId, ["A", "B"]);
});

describe("bulk action reconcile", () => {
  test("dispatches an action again once its worker has been silent for 5 minutes", async () => {
    const id = await start({ status: "running", heartbeatAt: ago(6 * MINUTE) });

    await reconcileBulkActions();

    expect(await read(id)).toMatchObject({ status: "running", dispatchCount: 1 });
    expect(enqueueSurveyBulkActionJob).toHaveBeenCalledExactlyOnceWith({
      bulkActionId: id,
      workspaceId: fixture.workspaceId,
      dispatchCount: 1,
    });
    // The new dispatch gets its own 5 minutes to start.
    await reconcileBulkActions();
    expect(enqueueSurveyBulkActionJob).toHaveBeenCalledTimes(1);
  });

  test("dispatches a queued action whose job was lost", async () => {
    const id = await start({}, ago(6 * MINUTE));
    await reconcileBulkActions();
    expect(await read(id)).toMatchObject({ status: "queued", dispatchCount: 1 });
  });

  test("leaves an action with a recent heartbeat alone", async () => {
    const id = await start({ status: "running", heartbeatAt: ago(4 * MINUTE) }, ago(10 * MINUTE));
    await reconcileBulkActions();
    expect(await read(id)).toMatchObject({ status: "running", dispatchCount: 0 });
    expect(enqueueSurveyBulkActionJob).not.toHaveBeenCalled();
  });

  test("gives up after 3 dispatches and marks the surveys it did not reach as interrupted", async () => {
    const id = await start({ status: "running", dispatchCount: 2, heartbeatAt: ago(6 * MINUTE) });
    await prisma.surveyBulkActionItem.updateMany({
      where: { bulkActionId: id, surveyId: surveyIds[0] },
      data: { outcome: "succeeded" },
    });

    await reconcileBulkActions();

    expect(await read(id)).toMatchObject({ status: "failed", errorCode: "interrupted" });
    expect(enqueueSurveyBulkActionJob).not.toHaveBeenCalled();
    const items = await prisma.surveyBulkActionItem.findMany({
      where: { bulkActionId: id },
      orderBy: { position: "asc" },
      select: { outcome: true, reason: true },
    });
    expect(items).toEqual([
      { outcome: "succeeded", reason: null },
      { outcome: "failed", reason: "interrupted" },
    ]);
  });

  test("one action that cannot be queued does not stop the next one", async () => {
    await start({ status: "running", heartbeatAt: ago(7 * MINUTE), requestedById: fixture.otherUserId });
    await start({ status: "running", heartbeatAt: ago(6 * MINUTE) });
    vi.mocked(enqueueSurveyBulkActionJob).mockRejectedValueOnce(new Error("redis down"));

    await reconcileBulkActions();

    expect(enqueueSurveyBulkActionJob).toHaveBeenCalledTimes(2);
  });

  test("deletes results 7 days after they were dismissed, and others after 90 days", async () => {
    const finished = { status: "completed" as const };
    const kept = [
      await start({ ...finished, dismissedAt: ago(6 * DAY), finishedAt: ago(6 * DAY) }),
      await start({ ...finished, finishedAt: ago(89 * DAY) }),
    ];
    const deleted = [
      await start({ ...finished, dismissedAt: ago(8 * DAY), finishedAt: ago(8 * DAY) }),
      await start({ ...finished, finishedAt: ago(91 * DAY) }),
    ];

    await reconcileBulkActions();

    const left = await prisma.surveyBulkAction.findMany({ select: { id: true } });
    expect(left.map(({ id }) => id).sort()).toEqual([...kept].sort());
    expect(await prisma.surveyBulkActionItem.count({ where: { bulkActionId: { in: deleted } } })).toBe(0);
  });
});
