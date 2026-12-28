import { createId } from "@paralleldrive/cuid2";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test } from "vitest";
import { AuthorizationError, TooManyRequestsError } from "@formbricks/types/errors";
import { BULK_ACTION_ID, WORKSPACE_ID, mocks, resetRouteMocks, scope } from "./lib/route-test-setup";
import { GET, POST } from "./route";

const url = `http://localhost/api/internal/workspaces/${WORKSPACE_ID}/survey-bulk-actions`;
const props = { params: Promise.resolve({ workspaceId: WORKSPACE_ID }) };
const ids = (count: number) => Array.from({ length: count }, () => createId());

const post = (body: unknown) =>
  POST(
    new NextRequest(url, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
    }),
    props
  );

const outcomeOf = async (response: Response) => [response.status, (await response.json()).code];

beforeEach(resetRouteMocks);

describe("POST survey-bulk-actions", () => {
  test("starts an action for 100 surveys and answers with it", async () => {
    const surveyIds = ids(100);

    const response = await post({ action: "pause", surveyIds });

    expect(response.status).toBe(202);
    expect((await response.json()).data).toEqual({ id: BULK_ACTION_ID, status: "queued" });
    expect(mocks.createBulkAction).toHaveBeenCalledWith(
      expect.objectContaining({ ...scope, action: "pause", exportFormat: null, surveyIds })
    );
    expect(mocks.dispatchBulkAction).toHaveBeenCalledTimes(1);
  });

  test("starts an export in the format it names", async () => {
    const surveyIds = ids(2);
    expect((await post({ action: "export", format: "xlsx", surveyIds })).status).toBe(202);
    expect(mocks.createBulkAction).toHaveBeenCalledWith(
      expect.objectContaining({ ...scope, action: "export", exportFormat: "xlsx", surveyIds })
    );
  });

  test("answers 409 for an export without storage, while other actions still start", async () => {
    mocks.isStorageConfigured = false;
    expect(await outcomeOf(await post({ action: "export", format: "json", surveyIds: ids(1) }))).toEqual([
      409,
      "bulk_action_unavailable",
    ]);
    expect(mocks.createBulkAction).not.toHaveBeenCalled();
    expect((await post({ action: "pause", surveyIds: ids(1) })).status).toBe(202);
  });

  test("refuses 101 surveys and names the limit", async () => {
    const response = await post({ action: "pause", surveyIds: ids(101) });
    expect(response.status).toBe(422);
    expect((await response.json()).detail).toContain("100");
    expect(mocks.createBulkAction).not.toHaveBeenCalled();
  });

  test("refuses no surveys, and the same survey twice", async () => {
    const [id] = ids(1);
    expect((await post({ action: "pause", surveyIds: [] })).status).toBe(422);
    expect((await post({ action: "pause", surveyIds: [id, id] })).status).toBe(422);
  });

  test.each([
    ["an unknown key", { action: "pause", surveyIds: ids(1), force: true }],
    ["an unknown action", { action: "publish", surveyIds: ids(1) }],
    ["a malformed id", { action: "pause", surveyIds: ["../x"] }],
    ["an export without a format", { action: "export", surveyIds: ids(1) }],
    ["an export in an unknown format", { action: "export", format: "csv", surveyIds: ids(1) }],
    ["a format on another action", { action: "pause", format: "json", surveyIds: ids(1) }],
  ])("answers 400 for %s", async (_label, body) => {
    expect((await post(body)).status).toBe(400);
    expect(mocks.createBulkAction).not.toHaveBeenCalled();
  });

  test("answers 403 without access to the workspace, and 401 without a session", async () => {
    mocks.assertCan.mockRejectedValue(new AuthorizationError("Forbidden"));
    expect((await post({ action: "pause", surveyIds: ids(1) })).status).toBe(403);
    expect(mocks.createBulkAction).not.toHaveBeenCalled();
    mocks.getSession.mockResolvedValue(null);
    expect((await post({ action: "pause", surveyIds: ids(1) })).status).toBe(401);
  });

  test("a user who can only read the workspace writes to none of the surveys", async () => {
    mocks.can.mockResolvedValue(false);
    await post({ action: "pause", surveyIds: ids(1) });
    expect(mocks.createBulkAction).toHaveBeenCalledWith(expect.objectContaining({ writableWhere: null }));
  });

  test("answers 409 while another action of this user runs", async () => {
    mocks.createBulkAction.mockResolvedValue(null);
    expect(await outcomeOf(await post({ action: "pause", surveyIds: ids(1) }))).toEqual([
      409,
      "bulk_action_running",
    ]);
  });

  test("answers 409 without a worker, and for an action nothing can carry out", async () => {
    expect(await outcomeOf(await post({ action: "archive", surveyIds: ids(1) }))).toEqual([
      409,
      "bulk_action_unavailable",
    ]);
    mocks.queueingConfig.mockReturnValue({ enabled: false });
    expect(await outcomeOf(await post({ action: "pause", surveyIds: ids(1) }))).toEqual([
      409,
      "bulk_action_unavailable",
    ]);
    expect(mocks.createBulkAction).not.toHaveBeenCalled();
  });

  test("answers 503 and fails the action when its job cannot be queued", async () => {
    mocks.dispatchBulkAction.mockRejectedValue(new Error("redis down"));
    expect((await post({ action: "pause", surveyIds: ids(1) })).status).toBe(503);
    expect(mocks.failBulkAction).toHaveBeenCalledWith(
      { bulkActionId: BULK_ACTION_ID, workspaceId: WORKSPACE_ID, dispatchCount: 0 },
      "enqueue_failed"
    );
  });

  test("answers 429 over the rate limit", async () => {
    mocks.applyRateLimit.mockRejectedValue(new TooManyRequestsError("slow down", 30));
    expect((await post({ action: "pause", surveyIds: ids(1) })).status).toBe(429);
  });
});

describe("GET survey-bulk-actions", () => {
  test("lists the caller's own actions in this workspace", async () => {
    const response = await GET(new NextRequest(url), props);
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual([{ id: BULK_ACTION_ID }]);
    expect(mocks.listBulkActions).toHaveBeenCalledWith(scope);
  });

  test("answers 403 without access to the workspace", async () => {
    mocks.assertCan.mockRejectedValue(new AuthorizationError("Forbidden"));
    expect((await GET(new NextRequest(url), props)).status).toBe(403);
  });
});
