import { withV3ApiWrapper } from "@/app/api/v3/lib/api-wrapper";
import { downloadBulkExportOperation } from "../../lib/operations";
import { ZSurveyBulkActionParams } from "../../schemas";

/**
 * `GET /api/internal/workspaces/{workspaceId}/survey-bulk-actions/{bulkActionId}/download`: a short-lived URL
 * for the file of the caller's own export. The only way to the file, and audited as `exported`.
 */
export const GET = withV3ApiWrapper({
  auth: "session",
  action: "exported",
  targetType: "file",
  schemas: { params: ZSurveyBulkActionParams },
  handler: async ({ authentication, parsedInput, requestId, instance, auditLog }) =>
    downloadBulkExportOperation({
      authentication,
      workspaceId: parsedInput.params.workspaceId,
      bulkActionId: parsedInput.params.bulkActionId,
      requestId,
      instance,
      auditLog,
    }),
});
