import { beforeEach, describe, expect, test, vi } from "vitest";
import { prisma } from "@formbricks/database";
import { deleteWorkspace } from "@/modules/workspaces/settings/lib/workspace";
import { reconcileBulkActions } from "./reconcile-bulk-actions";
import { getRequesterExport } from "./requester-export";
import { seedRunnerFixture } from "./runner-fixture";
import { getBulkExport } from "./service";

const storage = vi.hoisted(() => ({ files: new Set<string>(), beforeStored: vi.fn() }));

vi.mock("@formbricks/jobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@formbricks/jobs")>()),
  enqueueSurveyBulkActionNotifyJob: vi.fn(() => Promise.resolve()),
}));
// Storage is not part of the integration harness, so its bucket is a set of keys here.
vi.mock("@formbricks/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@formbricks/storage")>()),
  uploadFileStream: async (key: string, body: AsyncIterable<Buffer>) => {
    // Read to its end, as a real upload does.
    for await (const chunk of body) void chunk;
    await storage.beforeStored();
    storage.files.add(key);
    return { ok: true, data: undefined };
  },
  deleteFile: (key: string) => {
    storage.files.delete(key);
    return Promise.resolve({ ok: true, data: undefined });
  },
  deleteFilesByPrefix: (prefix: string) => {
    for (const key of storage.files) if (key.startsWith(prefix)) storage.files.delete(key);
    return Promise.resolve({ ok: true, data: undefined });
  },
}));

let fixture: Awaited<ReturnType<typeof seedRunnerFixture>>;

const startExport = async () =>
  fixture.start("export", await fixture.createSurveys([{ name: "NPS" }]), {
    requestedById: fixture.users.viewer,
    exportFormat: "json",
  });

beforeEach(async () => {
  storage.files.clear();
  storage.beforeStored.mockReset();
  fixture = await seedRunnerFixture();
});

describe("what is left of a bulk export", () => {
  test("nothing, once its workspace is deleted", async () => {
    const data = await startExport();
    await fixture.work(data);
    expect(storage.files.size).toBe(1);

    await deleteWorkspace(fixture.workspaceId);

    expect(await prisma.surveyBulkAction.count({ where: { workspaceId: fixture.workspaceId } })).toBe(0);
    expect(await prisma.surveyBulkActionItem.count({ where: { bulkActionId: data.bulkActionId } })).toBe(0);
    expect(storage.files.size).toBe(0);
  });

  test("nothing, when its workspace is deleted while the file is still being stored", async () => {
    storage.beforeStored.mockImplementationOnce(() => deleteWorkspace(fixture.workspaceId));

    await fixture.work(await startExport());

    expect(storage.beforeStored).toHaveBeenCalledTimes(1);
    expect(storage.files.size).toBe(0);
  });

  test("a file nobody can reach until it expires, once its requester is deleted", async () => {
    const data = await startExport();
    await fixture.work(data);
    const { bulkActionId, workspaceId } = data;
    await prisma.user.delete({ where: { id: fixture.users.viewer } });

    for (const userId of Object.values(fixture.users)) {
      expect(await getBulkExport({ id: bulkActionId, workspaceId, requestedById: userId })).toBeNull();
      const session = { user: { id: userId }, expires: new Date(Date.now() + 60_000).toISOString() };
      expect(await getRequesterExport(bulkActionId, session)).toBeNull();
    }
    await reconcileBulkActions();
    expect(storage.files.size).toBe(1);

    await prisma.surveyBulkAction.update({
      where: { id: bulkActionId },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    await reconcileBulkActions();
    expect(storage.files.size).toBe(0);
  });
});
