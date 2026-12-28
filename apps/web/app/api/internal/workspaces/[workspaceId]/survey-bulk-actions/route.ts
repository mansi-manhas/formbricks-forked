import { withV3ApiWrapper } from "@/app/api/v3/lib/api-wrapper";
import { rateLimitConfigs } from "@/modules/core/rate-limit/rate-limit-configs";
import { ZWorkspaceIdParams } from "../../schemas";
import { listBulkActionsOperation, startBulkActionOperation } from "./lib/operations";
import { ZSurveyBulkActionBody } from "./schemas";

/**
 * `POST /api/internal/workspaces/{workspaceId}/survey-bulk-actions`: start one action on up to 100 surveys.
 * A background job carries it out, and writes the audit record of each survey it changes.
 */
export const POST = withV3ApiWrapper({
  auth: "session",
  schemas: { params: ZWorkspaceIdParams, body: ZSurveyBulkActionBody },
  customRateLimitConfig: rateLimitConfigs.actions.surveyBulkAction,
  handler: async ({ authentication, parsedInput, requestId, instance }) =>
    startBulkActionOperation({
      authentication,
      workspaceId: parsedInput.params.workspaceId,
      action: parsedInput.body.action,
      format: parsedInput.body.format,
      surveyIds: parsedInput.body.surveyIds,
      requestId,
      instance,
    }),
});

/** `GET`: the caller's running action and the results they have not dismissed. The Survey list polls it. */
export const GET = withV3ApiWrapper({
  auth: "session",
  schemas: { params: ZWorkspaceIdParams },
  handler: async ({ authentication, parsedInput, requestId, instance }) =>
    listBulkActionsOperation({
      authentication,
      workspaceId: parsedInput.params.workspaceId,
      requestId,
      instance,
    }),
});
