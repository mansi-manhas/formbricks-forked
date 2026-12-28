import "server-only";
import { logger } from "@formbricks/logger";
import { mapV3ThrownError } from "@/app/api/v3/lib/errors";
import type { TV3AuditLog, TV3Authentication } from "@/app/api/v3/lib/types";
import { getAuthorizedV3Survey } from "@/app/api/v3/surveys/authorization";
import { buildAttachmentContentDisposition, buildDownloadFileName } from "@/lib/utils/content-disposition";
import { buildExportFile } from "@/modules/survey/export/lib/build-export-file";
import { FALLBACK_EXPORT_FILE_NAME, type TSurveyExportFormat } from "@/modules/survey/export/lib/formats";

/**
 * One survey as a downloadable file. Anyone who may read the survey may export it, read-only members
 * included: the file holds nothing the survey page does not show. An unknown survey and one the caller
 * may not read get the same 403, so the route cannot be used to probe for surveys.
 *
 * The body is the file's bytes, sent whole with a `Content-Length` rather than streamed: a survey body is
 * capped at 2 MB, and a client that knows the length can tell a complete download from a cut one. Each
 * format is a Formbricks file (ADR 0024) or an Excel export (ADR 0027), with the same headers, access
 * check and audit event.
 */
export async function exportSurveyOperation({
  surveyId,
  format,
  authentication,
  requestId,
  instance,
  auditLog,
}: {
  surveyId: string;
  format: TSurveyExportFormat;
  authentication: TV3Authentication;
  requestId: string;
  instance: string;
  auditLog?: TV3AuditLog;
}): Promise<Response> {
  const log = logger.withContext({ requestId, surveyId, format });

  try {
    const { survey, authResult, response, visibility } = await getAuthorizedV3Survey({
      surveyId,
      authentication,
      access: "read",
      requestId,
      instance,
    });

    if (response) {
      log.warn({ statusCode: response.status }, "Survey not found or not accessible");
      return response;
    }

    const { body, contentType, extension, fileFormat } = await buildExportFile({
      format,
      survey,
      visibility,
      authentication,
    });
    const fileName = buildDownloadFileName(survey.name, extension, FALLBACK_EXPORT_FILE_NAME);

    // Only once access is granted: a refused request must not file an event under the organization of a
    // survey the caller could not see.
    if (auditLog) {
      auditLog.organizationId = authResult.organizationId;
      auditLog.targetId = survey.id;
      auditLog.newObject = { format, fileFormat, workspaceId: survey.workspaceId };
    }

    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": buildAttachmentContentDisposition(fileName),
        "Content-Length": String(body.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return mapV3ThrownError(error, { log, requestId, instance, operation: "surveys.export" });
  }
}
