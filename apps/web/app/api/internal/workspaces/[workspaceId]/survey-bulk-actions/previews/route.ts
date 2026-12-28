import { withV3ApiWrapper } from "@/app/api/v3/lib/api-wrapper";
import { ZWorkspaceIdParams } from "../../../schemas";
import { previewBulkActionOperation } from "../lib/operations";
import { ZSurveyBulkActionPreviewBody } from "../schemas";

/**
 * `POST /api/internal/workspaces/{workspaceId}/survey-bulk-actions/previews`: what the confirmation of a bulk
 * action needs. It changes nothing, and is a POST because it carries up to 100 ids.
 */
export const POST = withV3ApiWrapper({
  auth: "session",
  schemas: { params: ZWorkspaceIdParams, body: ZSurveyBulkActionPreviewBody },
  handler: async ({ authentication, parsedInput, requestId, instance }) =>
    previewBulkActionOperation({
      authentication,
      workspaceId: parsedInput.params.workspaceId,
      surveyIds: parsedInput.body.surveyIds,
      requestId,
      instance,
    }),
});
