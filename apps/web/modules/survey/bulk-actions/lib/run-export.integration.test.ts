import { strFromU8, unzipSync } from "fflate";
import { beforeEach, describe, expect, test, vi } from "vitest";
import * as XLSX from "xlsx";
import { prisma } from "@formbricks/database";
import { enqueueSurveyBulkActionNotifyJob } from "@formbricks/jobs";
import { StorageErrorCode, type uploadFileStream } from "@formbricks/storage";
import { exportSurveyOperation } from "@/app/api/internal/surveys/[surveyId]/export/lib/operations";
import { sessionOf } from "@/integration/dashboards-fixture";
import { queueAuditEventWithoutRequest } from "@/modules/ee/audit-logs/lib/handler";
import { seedRunnerFixture } from "./runner-fixture";

const mocks = vi.hoisted(() => ({
  objects: new Map<string, Uint8Array>(),
  uploadFileStream: vi.fn(),
  maxBytes: 500 * 1024 * 1024,
}));

vi.mock("@/modules/ee/audit-logs/lib/handler", () => ({
  queueAuditEvent: vi.fn(() => Promise.reject(new Error("no request"))),
  queueAuditEventWithoutRequest: vi.fn(() => Promise.resolve()),
}));
vi.mock("@formbricks/jobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@formbricks/jobs")>()),
  enqueueSurveyBulkActionNotifyJob: vi.fn(() => Promise.resolve()),
}));
// Storage is not part of the integration harness, so its bucket is a map here.
vi.mock("@formbricks/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@formbricks/storage")>()),
  uploadFileStream: mocks.uploadFileStream,
  deleteFile: (key: string) => {
    mocks.objects.delete(key);
    return Promise.resolve({ ok: true, data: undefined });
  },
}));
vi.mock("./constants", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./constants")>()),
  get BULK_EXPORT_MAX_BYTES() {
    return mocks.maxBytes;
  },
}));

type TUpload = typeof uploadFileStream;

const store: TUpload = async (key, body) => {
  const chunks: Buffer[] = [];
  for await (const chunk of body) chunks.push(chunk as Buffer);
  mocks.objects.set(key, Buffer.concat(chunks));
  return { ok: true, data: undefined };
};
const refuse: TUpload = () => Promise.resolve({ ok: false, error: { code: StorageErrorCode.Unknown } });

let fixture: Awaited<ReturnType<typeof seedRunnerFixture>>;

const keyOf = (bulkActionId: string) => `${fixture.workspaceId}/private/bulk-exports/${bulkActionId}.zip`;
const filesOf = (bulkActionId: string) => {
  const archive = mocks.objects.get(keyOf(bulkActionId));
  return archive ? unzipSync(archive) : null;
};
const read = (id: string) => prisma.surveyBulkAction.findUniqueOrThrow({ where: { id } });
const audited = () =>
  vi
    .mocked(queueAuditEventWithoutRequest)
    .mock.calls.map(([event]) => `${event.action} ${event.targetId} ${event.status}`)
    .sort((a, b) => a.localeCompare(b));
const exportedOnce = (surveyIds: string[]) =>
  surveyIds.map((id) => `exported ${id} success`).sort((a, b) => a.localeCompare(b));
const startExport = (surveyIds: string[], exportFormat = "json") =>
  fixture.start("export", surveyIds, { requestedById: fixture.users.viewer, exportFormat });

beforeEach(async () => {
  fixture = await seedRunnerFixture();
  mocks.objects.clear();
  mocks.maxBytes = 500 * 1024 * 1024;
  mocks.uploadFileStream.mockReset().mockImplementation(store);
  vi.mocked(queueAuditEventWithoutRequest).mockClear();
  vi.mocked(enqueueSurveyBulkActionNotifyJob).mockClear();
});

describe("bulk export", () => {
  test("a read-only member gets one file per survey, each like that survey's own export", async () => {
    const surveyIds = await fixture.createSurveys([
      { name: "NPS" },
      { name: "NPS", archivedAt: new Date("2026-12-01") },
      { name: "Churn / Q4", status: "draft" },
    ]);
    const data = await startExport(surveyIds);

    const items = await fixture.work(data);

    expect(items.map(({ outcome }) => outcome)).toEqual(["succeeded", "succeeded", "succeeded"]);
    const files = filesOf(data.bulkActionId)!;
    expect(Object.keys(files).sort()).toEqual([
      "Churn Q4.formbricks.json",
      "NPS (2).formbricks.json",
      "NPS.formbricks.json",
    ]);
    const single = await exportSurveyOperation({
      surveyId: surveyIds[2],
      format: "json",
      authentication: sessionOf(fixture.users.viewer),
      requestId: "req",
      instance: "/",
    });
    const withoutTime = (text: string) => text.replace(/"exportedAt": "[^"]+"/, "");
    expect(withoutTime(strFromU8(files["Churn Q4.formbricks.json"]))).toEqual(
      withoutTime(await single.text())
    );

    const row = await read(data.bulkActionId);
    expect(row).toMatchObject({ status: "completed", storageKey: keyOf(data.bulkActionId) });
    expect(row.expiresAt!.getTime() - row.finishedAt!.getTime()).toBe(24 * 60 * 60_000);
    expect(audited()).toEqual(exportedOnce(surveyIds));
    expect(enqueueSurveyBulkActionNotifyJob).toHaveBeenCalledExactlyOnceWith({
      bulkActionId: data.bulkActionId,
      workspaceId: fixture.workspaceId,
    });
  });

  test("writes Excel files too", async () => {
    const surveyIds = await fixture.createSurveys([{ name: "NPS" }]);
    const data = await startExport(surveyIds, "xlsx");
    await fixture.work(data);
    const workbook = XLSX.read(filesOf(data.bulkActionId)!["NPS.xlsx"]);
    expect(workbook.SheetNames.length).toBeGreaterThan(0);
  });

  test("a survey that is gone leaves the others in the file", async () => {
    const [kept, gone] = await fixture.createSurveys([{ name: "Kept" }, { name: "Gone" }]);
    const data = await startExport([gone, kept]);
    await prisma.survey.delete({ where: { id: gone } });

    const items = await fixture.work(data);

    expect(items.map(({ outcome, reason }) => [outcome, reason])).toEqual([
      ["failed", "not_found"],
      ["succeeded", null],
    ]);
    expect(Object.keys(filesOf(data.bulkActionId)!)).toEqual(["Kept.formbricks.json"]);
    expect((await read(data.bulkActionId)).status).toBe("completed");
  });

  test("fails without a file when no survey could be exported", async () => {
    const surveyIds = await fixture.createSurveys([{}]);
    const data = await fixture.start("export", surveyIds, {
      requestedById: fixture.users.outsider,
      exportFormat: "json",
    });

    const items = await fixture.work(data);

    expect(items.map(({ outcome, reason }) => [outcome, reason])).toEqual([["failed", "not_found"]]);
    expect(await read(data.bulkActionId)).toMatchObject({
      status: "failed",
      errorCode: "nothing_exported",
      storageKey: null,
      expiresAt: null,
    });
    expect(mocks.objects.size).toBe(0);
    expect(audited()).toEqual([`exported ${surveyIds[0]} failure`]);
    expect(enqueueSurveyBulkActionNotifyJob).toHaveBeenCalledTimes(1);
  });

  test("leaves out a survey that would take the file over its size limit", async () => {
    const surveyIds = await fixture.createSurveys([{ name: "Fits" }]);
    const probe = await startExport(surveyIds);
    await fixture.work(probe);
    const [{ length }] = Object.values(filesOf(probe.bulkActionId)!);
    mocks.maxBytes = Math.ceil(length * 1.5);

    const data = await startExport([...surveyIds, ...(await fixture.createSurveys([{ name: "Over" }]))]);
    const items = await fixture.work(data);

    expect(items.map(({ outcome }) => outcome).sort()).toEqual(["failed", "succeeded"]);
    expect(Object.keys(filesOf(data.bulkActionId)!)).toHaveLength(1);
  });

  test("a retry after a failed upload starts over: every survey is in the file, and audited once", async () => {
    const surveyIds = await fixture.createSurveys([{ name: "A" }, { name: "B" }]);
    const data = await startExport(surveyIds);
    mocks.uploadFileStream.mockImplementationOnce(refuse);

    await expect(fixture.work(data, { attempt: 1, maxAttempts: 2 })).rejects.toThrow("upload stopped");
    expect((await read(data.bulkActionId)).status).toBe("running");
    expect(audited()).toEqual([]);

    const items = await fixture.work(data, { attempt: 2, maxAttempts: 2 });
    expect(items.map(({ outcome }) => outcome)).toEqual(["succeeded", "succeeded"]);
    expect(Object.keys(filesOf(data.bulkActionId)!)).toHaveLength(2);
    expect(audited()).toEqual(exportedOnce(surveyIds));
  });

  test("an upload that keeps failing exports nothing: no survey reads as exported", async () => {
    const data = await startExport(await fixture.createSurveys([{ name: "A" }, { name: "B" }]));
    mocks.uploadFileStream.mockImplementation(refuse);

    const items = await fixture.work(data);

    expect(new Set(items.map(({ outcome }) => outcome))).toEqual(new Set(["failed"]));
    expect(await read(data.bulkActionId)).toMatchObject({ status: "failed", storageKey: null });
    expect(audited().filter((record) => record.endsWith("success"))).toEqual([]);
    expect(enqueueSurveyBulkActionNotifyJob).toHaveBeenCalledTimes(1);
  });

  test("a process that is stopping keeps no half-made file, and the next one makes a whole one", async () => {
    const surveyIds = await fixture.createSurveys(["A", "B", "C", "D", "E", "F"].map((name) => ({ name })));
    const data = await startExport(surveyIds);
    let checks = 0;
    await fixture.work(data, { isStopping: () => ++checks > 5 });
    expect(await read(data.bulkActionId)).toMatchObject({ status: "running", finishedAt: null });

    await fixture.work(data);

    expect(Object.keys(filesOf(data.bulkActionId)!)).toHaveLength(6);
    expect(audited()).toHaveLength(6);
  });

  test("a worker replaced during the upload leaves the export and its file to the new one", async () => {
    const data = await startExport(await fixture.createSurveys([{ name: "A" }]));
    mocks.uploadFileStream.mockImplementationOnce(async (...args: Parameters<TUpload>) => {
      const result = await store(...args);
      await prisma.surveyBulkAction.update({
        where: { id: data.bulkActionId },
        data: { dispatchCount: 1 },
      });
      return result;
    });

    await fixture.work(data);

    expect(await read(data.bulkActionId)).toMatchObject({ status: "running", finishedAt: null });
    expect(mocks.objects.size).toBe(1);
    expect(audited()).toEqual([]);
    expect(enqueueSurveyBulkActionNotifyJob).not.toHaveBeenCalled();
  });

  test("a file finished after its export was given up is deleted", async () => {
    const data = await startExport(await fixture.createSurveys([{ name: "A" }]));
    mocks.uploadFileStream.mockImplementationOnce(async (...args: Parameters<TUpload>) => {
      const result = await store(...args);
      await prisma.surveyBulkAction.update({ where: { id: data.bulkActionId }, data: { status: "failed" } });
      return result;
    });

    await fixture.work(data);

    expect(mocks.uploadFileStream).toHaveBeenCalledTimes(1);
    expect(mocks.objects.size).toBe(0);
  });
});
