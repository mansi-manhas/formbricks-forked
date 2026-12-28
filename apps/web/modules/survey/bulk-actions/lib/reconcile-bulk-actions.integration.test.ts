import { beforeEach, describe, expect, test, vi } from "vitest";
import { prisma } from "@formbricks/database";
import { enqueueSurveyBulkActionJob } from "@formbricks/jobs";
import { sendSurveyBulkExportFailedEmail, sendSurveyBulkExportReadyEmail } from "@/modules/email";
import { createSurveys, seedBulkActionFixture } from "./integration-fixture";
import { reconcileBulkActions } from "./reconcile-bulk-actions";
import { createBulkAction } from "./service";
import type { TSurveyBulkActionKind, TSurveyBulkActionStatus } from "./types";

vi.mock("@formbricks/jobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@formbricks/jobs")>()),
  enqueueSurveyBulkActionJob: vi.fn(),
}));
const storage = vi.hoisted(() => ({ deleteFile: vi.fn() }));
vi.mock("@formbricks/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@formbricks/storage")>()),
  deleteFile: storage.deleteFile,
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
    seenAt?: Date;
    notifiedAt?: Date;
    expiresAt?: Date;
    storageKey?: string;
  },
  updatedAt: Date | undefined = data.heartbeatAt,
  action: TSurveyBulkActionKind = "pause"
): Promise<string> => {
  const row = await createBulkAction({
    workspaceId: fixture.workspaceId,
    requestedById: fixture.userId,
    action,
    exportFormat: action === "export" ? "json" : null,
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
  vi.mocked(sendSurveyBulkExportReadyEmail).mockClear();
  vi.mocked(sendSurveyBulkExportFailedEmail).mockClear();
  storage.deleteFile.mockReset().mockResolvedValue({ ok: true, data: undefined });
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

  // Under the same number, so a job that is only waiting keeps its place, and a lost one is queued again.
  test("queues a waiting action again without using up a dispatch, however often", async () => {
    const id = await start({ dispatchCount: 2 }, ago(6 * MINUTE));
    await reconcileBulkActions();
    await reconcileBulkActions();
    expect(await read(id)).toMatchObject({ status: "queued", dispatchCount: 2 });
    expect(enqueueSurveyBulkActionJob).toHaveBeenCalledExactlyOnceWith({
      bulkActionId: id,
      workspaceId: fixture.workspaceId,
      dispatchCount: 2,
    });
  });

  test("gives up an action no worker started for a day, instead of surprising its requester later", async () => {
    const id = await start({}, ago(6 * MINUTE));
    await prisma.surveyBulkAction.updateMany({ where: { id }, data: { createdAt: ago(DAY + MINUTE) } });
    await prisma.$executeRaw`UPDATE "SurveyBulkAction" SET "updated_at" = ${ago(6 * MINUTE)} WHERE "id" = ${id}`;
    await reconcileBulkActions();
    expect(await read(id)).toMatchObject({ status: "failed", errorCode: "interrupted" });
    expect(enqueueSurveyBulkActionJob).not.toHaveBeenCalled();
  });

  test("does not give up an action whose worker came back in the meantime", async () => {
    await start({ status: "running", heartbeatAt: ago(7 * MINUTE), requestedById: fixture.otherUserId });
    const id = await start({ status: "running", dispatchCount: 2, heartbeatAt: ago(6 * MINUTE) });
    vi.mocked(enqueueSurveyBulkActionJob).mockImplementationOnce(async () => {
      await prisma.surveyBulkAction.update({ where: { id }, data: { heartbeatAt: new Date() } });
      return undefined as never;
    });

    await reconcileBulkActions();

    expect(enqueueSurveyBulkActionJob).toHaveBeenCalledTimes(1);
    expect(await read(id)).toMatchObject({ status: "running", errorCode: null });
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

  const startExport = (data: Parameters<typeof start>[0]) => start(data, undefined, "export");
  const storageKeyOf = async (id: string) =>
    (await prisma.surveyBulkAction.findUniqueOrThrow({ where: { id } })).storageKey;

  test("deletes the files of expired and failed exports, and keeps the others", async () => {
    const seen = { finishedAt: ago(MINUTE), seenAt: ago(MINUTE) };
    const expired = await startExport({
      ...seen,
      status: "completed",
      storageKey: "expired",
      expiresAt: ago(MINUTE),
    });
    const failed = await startExport({ ...seen, status: "failed", storageKey: "failed" });
    const ready = await startExport({
      ...seen,
      status: "completed",
      storageKey: "ready",
      expiresAt: new Date(Date.now() + DAY),
    });
    const running = await startExport({ status: "running", heartbeatAt: new Date(), storageKey: "running" });

    await reconcileBulkActions();

    expect(new Set(storage.deleteFile.mock.calls.flat())).toEqual(new Set(["expired", "failed"]));
    expect(await Promise.all([expired, failed, ready, running].map(storageKeyOf))).toEqual([
      null,
      null,
      "ready",
      "running",
    ]);
  });

  test("tries again when storage could not delete a file, and goes on with the next", async () => {
    const finished = { status: "failed" as const, finishedAt: ago(MINUTE), seenAt: ago(MINUTE) };
    const first = await startExport({ ...finished, storageKey: "stuck" });
    const second = await startExport({ ...finished, storageKey: "fine" });
    storage.deleteFile.mockImplementation((key: string) =>
      Promise.resolve(key === "stuck" ? { ok: false, error: { code: "unknown" } } : { ok: true })
    );

    await reconcileBulkActions();

    expect(await storageKeyOf(first)).toBe("stuck");
    expect(await storageKeyOf(second)).toBeNull();
  });

  test("sends the email of an export whose notify job was lost, once", async () => {
    const expiresAt = new Date(Date.now() + DAY);
    const lost = await startExport({ status: "completed", finishedAt: ago(3 * MINUTE), expiresAt });
    await startExport({ status: "failed", finishedAt: ago(3 * MINUTE) });
    // Its own job still has time, somebody saw it, it was sent, and it ended too long ago to matter.
    await startExport({ status: "completed", finishedAt: ago(MINUTE), expiresAt });
    await startExport({ status: "completed", finishedAt: ago(3 * MINUTE), expiresAt, seenAt: new Date() });
    await startExport({
      status: "completed",
      finishedAt: ago(3 * MINUTE),
      expiresAt,
      notifiedAt: new Date(),
    });
    await startExport({ status: "failed", finishedAt: ago(2 * DAY) });
    await start({ status: "completed", finishedAt: ago(3 * MINUTE) });

    await reconcileBulkActions();
    await reconcileBulkActions();

    expect(sendSurveyBulkExportReadyEmail).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ bulkActionId: lost, email: "requester@example.com" })
    );
    expect(sendSurveyBulkExportFailedEmail).toHaveBeenCalledTimes(1);
  });
});
