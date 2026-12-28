import { withV3ApiWrapper } from "@/app/api/v3/lib/api-wrapper";
import { updateBulkActionOperation } from "../lib/operations";
import { ZSurveyBulkActionParams, ZSurveyBulkActionPatchBody } from "../schemas";

/**
 * `PATCH /api/internal/workspaces/{workspaceId}/survey-bulk-actions/{bulkActionId}`: note that the caller saw
 * the result, or dismiss it.
 */
export const PATCH = withV3ApiWrapper({
  auth: "session",
  schemas: { params: ZSurveyBulkActionParams, body: ZSurveyBulkActionPatchBody },
  handler: async ({ authentication, parsedInput, requestId, instance }) =>
    updateBulkActionOperation({
      authentication,
      workspaceId: parsedInput.params.workspaceId,
      bulkActionId: parsedInput.params.bulkActionId,
      update: "seen" in parsedInput.body ? "seen" : "dismissed",
      requestId,
      instance,
    }),
});
