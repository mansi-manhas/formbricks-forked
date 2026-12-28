import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { AuthorizationError } from "@formbricks/types/errors";
import { BULK_ACTION_ID, WORKSPACE_ID, mocks, resetRouteMocks, scope } from "../../lib/route-test-setup";
import { GET } from "./route";

const storage = vi.hoisted(() => ({ sign: vi.fn() }));
vi.mock("@formbricks/storage", () => ({
  getSignedDownloadUrl: storage.sign,
  StorageErrorCode: { FileNotFoundError: "file_not_found_error" },
}));

const KEY = `${WORKSPACE_ID}/private/bulk-exports/${BULK_ACTION_ID}.zip`;
const HOUR = 60 * 60_000;

const completed = (overrides: Record<string, unknown> = {}) => ({
  id: BULK_ACTION_ID,
  status: "completed",
  storageKey: KEY,
  createdAt: new Date("2026-12-26T10:00:00.000Z"),
  expiresAt: new Date(Date.now() + HOUR),
  ...overrides,
});

const get = () =>
  GET(
    new NextRequest(
      `http://localhost/api/internal/workspaces/${WORKSPACE_ID}/survey-bulk-actions/${BULK_ACTION_ID}/download`
    ),
    { params: Promise.resolve({ workspaceId: WORKSPACE_ID, bulkActionId: BULK_ACTION_ID }) }
  );
const outcomeOf = async (response: Response) => [response.status, (await response.json()).code];

beforeEach(() => {
  resetRouteMocks();
  mocks.getBulkExport.mockResolvedValue(completed());
  storage.sign.mockReset().mockResolvedValue({ ok: true, data: "https://storage.example/signed" });
});

describe("GET survey-bulk-actions/{bulkActionId}/download", () => {
  test("answers a short-lived URL to the requester, and records the export", async () => {
    const response = await get();

    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ url: "https://storage.example/signed" });
    expect(mocks.getBulkExport).toHaveBeenCalledWith({ ...scope, id: BULK_ACTION_ID });
    expect(storage.sign).toHaveBeenCalledWith(KEY, {
      expiresIn: 15 * 60,
      responseContentDisposition: expect.stringContaining('filename="surveys-2026-12-26.zip"'),
    });
    expect(mocks.queueAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "exported",
        targetType: "file",
        targetId: BULK_ACTION_ID,
        status: "success",
      })
    );
  });

  test("answers 404 for another member's export", async () => {
    mocks.getBulkExport.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
    expect(storage.sign).not.toHaveBeenCalled();
  });

  test.each(["queued", "running", "failed"])("answers 409 while the export is %s", async (status) => {
    mocks.getBulkExport.mockResolvedValue(completed({ status, expiresAt: null }));
    expect(await outcomeOf(await get())).toEqual([409, "bulk_export_not_ready"]);
    expect(storage.sign).not.toHaveBeenCalled();
  });

  test.each([
    ["past its expiry but not deleted yet", { expiresAt: new Date(Date.now() - 1) }],
    ["whose file was deleted", { storageKey: null }],
  ])("answers 410 for an export %s", async (_label, overrides) => {
    mocks.getBulkExport.mockResolvedValue(completed(overrides));
    expect(await outcomeOf(await get())).toEqual([410, "bulk_export_expired"]);
    expect(storage.sign).not.toHaveBeenCalled();
  });

  test("answers 410 when the file is missing from storage, and 500 when storage fails", async () => {
    storage.sign.mockResolvedValue({ ok: false, error: { code: "file_not_found_error" } });
    expect(await outcomeOf(await get())).toEqual([410, "bulk_export_expired"]);
    storage.sign.mockResolvedValue({ ok: false, error: { code: "unknown" } });
    expect((await get()).status).toBe(500);
  });

  test("answers 403 to a requester who lost access to the workspace", async () => {
    mocks.assertCan.mockRejectedValue(new AuthorizationError("Forbidden"));
    expect((await get()).status).toBe(403);
    expect(mocks.getBulkExport).not.toHaveBeenCalled();
    expect(storage.sign).not.toHaveBeenCalled();
  });
});
