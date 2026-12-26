import { createId } from "@paralleldrive/cuid2";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { AuthorizationError } from "@formbricks/types/errors";
import { WORKSPACE_ID, mocks, resetRouteMocks } from "../lib/route-test-setup";
import { POST } from "./route";

const previewMocks = vi.hoisted(() => ({ getBulkActionPreview: vi.fn(), getCreativesAccess: vi.fn() }));
vi.mock("@/modules/survey/bulk-actions/lib/preview", () => ({
  getBulkActionPreview: previewMocks.getBulkActionPreview,
}));
vi.mock("@/modules/ee/creatives/lib/access", () => ({
  getCreativesAccess: previewMocks.getCreativesAccess,
}));

const ids = (count: number) => Array.from({ length: count }, () => createId());

const post = (body: unknown) =>
  POST(
    new NextRequest(`http://localhost/api/internal/workspaces/${WORKSPACE_ID}/survey-bulk-actions/previews`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
    }),
    { params: Promise.resolve({ workspaceId: WORKSPACE_ID }) }
  );

beforeEach(() => {
  resetRouteMocks();
  previewMocks.getBulkActionPreview.mockResolvedValue([{ surveyId: "a" }]);
  previewMocks.getCreativesAccess.mockResolvedValue("full");
});

describe("POST survey-bulk-actions/previews", () => {
  test("answers for up to 100 surveys", async () => {
    const surveyIds = ids(100);
    const response = await post({ surveyIds });
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ surveys: [{ surveyId: "a" }] });
    expect(previewMocks.getBulkActionPreview).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: WORKSPACE_ID, surveyIds, includeCreatives: true })
    );
  });

  test("leaves creatives out without Creatives access", async () => {
    previewMocks.getCreativesAccess.mockResolvedValue("none");
    await post({ surveyIds: ids(1) });
    expect(previewMocks.getBulkActionPreview).toHaveBeenCalledWith(
      expect.objectContaining({ includeCreatives: false })
    );
  });

  test("refuses 101 surveys, and a caller without access to the workspace", async () => {
    expect((await post({ surveyIds: ids(101) })).status).toBe(422);
    mocks.assertCan.mockRejectedValue(new AuthorizationError("Forbidden"));
    expect((await post({ surveyIds: ids(1) })).status).toBe(403);
    expect(previewMocks.getBulkActionPreview).not.toHaveBeenCalled();
  });
});
