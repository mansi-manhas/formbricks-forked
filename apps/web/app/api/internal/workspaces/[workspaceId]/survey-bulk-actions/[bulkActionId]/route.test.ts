import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test } from "vitest";
import { AuthorizationError } from "@formbricks/types/errors";
import { BULK_ACTION_ID, WORKSPACE_ID, mocks, resetRouteMocks, scope } from "../lib/route-test-setup";
import { PATCH } from "./route";

const patch = (body: unknown) =>
  PATCH(
    new NextRequest(
      `http://localhost/api/internal/workspaces/${WORKSPACE_ID}/survey-bulk-actions/${BULK_ACTION_ID}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
      }
    ),
    { params: Promise.resolve({ workspaceId: WORKSPACE_ID, bulkActionId: BULK_ACTION_ID }) }
  );

beforeEach(resetRouteMocks);

describe("PATCH survey-bulk-actions/{bulkActionId}", () => {
  test("marks the caller's own action as seen, or dismisses it", async () => {
    expect((await patch({ seen: true })).status).toBe(200);
    expect(mocks.markBulkActionSeen).toHaveBeenCalledWith({ ...scope, id: BULK_ACTION_ID });
    expect(mocks.dismissBulkAction).not.toHaveBeenCalled();

    expect((await patch({ dismissed: true })).status).toBe(200);
    expect(mocks.dismissBulkAction).toHaveBeenCalledWith({ ...scope, id: BULK_ACTION_ID });
  });

  test("answers 404 for an action that is not the caller's", async () => {
    mocks.dismissBulkAction.mockResolvedValue("not_found");
    expect((await patch({ dismissed: true })).status).toBe(404);
  });

  test("answers 409 while the action runs", async () => {
    mocks.dismissBulkAction.mockResolvedValue("running");
    const response = await patch({ dismissed: true });
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("bulk_action_running");
  });

  test.each([{}, { seen: false }, { seen: true, dismissed: true }, { status: "completed" }])(
    "answers 400 for %j",
    async (body) => {
      expect((await patch(body)).status).toBe(400);
    }
  );

  test("answers 403 without access to the workspace", async () => {
    mocks.assertCan.mockRejectedValue(new AuthorizationError("Forbidden"));
    expect((await patch({ seen: true })).status).toBe(403);
    expect(mocks.markBulkActionSeen).not.toHaveBeenCalled();
  });
});
