import "server-only";
import { logger } from "@formbricks/logger";
import { StorageErrorCode, getSignedDownloadUrl } from "@formbricks/storage";
import { requireSessionWorkspaceAccess } from "@/app/api/v3/lib/auth";
import {
  problemConflict,
  problemGone,
  problemInternalError,
  problemNotFound,
  problemServiceUnavailable,
  problemUnauthorized,
  problemUnprocessableContent,
  successResponse,
} from "@/app/api/v3/lib/response";
import type { TV3AuditLog, TV3Authentication } from "@/app/api/v3/lib/types";
import { can } from "@/lib/authorization";
import { IS_STORAGE_CONFIGURED } from "@/lib/constants";
import { getJobsQueueingConfig } from "@/lib/jobs/config";
import { resolveSurveyActorContext } from "@/lib/survey/visibility/actor-context";
import { buildVisibleSurveyWhere, buildWritableSurveyWhere } from "@/lib/survey/visibility/predicate";
import { isNewReleaseWorkEnabled } from "@/lib/upgrade/compatibility";
import { buildAttachmentContentDisposition } from "@/lib/utils/content-disposition";
import { loggableError } from "@/lib/utils/loggable-error";
import { getCreativesAccess } from "@/modules/ee/creatives/lib/access";
import { hasCreatives } from "@/modules/ee/creatives/lib/access-rules";
import {
  BULK_EXPORT_DOWNLOAD_URL_TTL_SECONDS,
  MAX_BULK_ACTION_SURVEYS,
} from "@/modules/survey/bulk-actions/lib/constants";
import { buildBulkExportFileName } from "@/modules/survey/bulk-actions/lib/export-file-names";
import { failBulkAction } from "@/modules/survey/bulk-actions/lib/fail-bulk-action";
import { BULK_ACTION_ITEM_RUNNERS } from "@/modules/survey/bulk-actions/lib/item-runners";
import { getBulkActionPreview } from "@/modules/survey/bulk-actions/lib/preview";
import {
  createBulkAction,
  dismissBulkAction,
  dispatchBulkAction,
  getBulkAction,
  getBulkExport,
  listBulkActions,
  markBulkActionSeen,
} from "@/modules/survey/bulk-actions/lib/service";
import type { TSurveyBulkActionKind } from "@/modules/survey/bulk-actions/lib/types";
import type { TSurveyExportFormat } from "@/modules/survey/export/lib/formats";

interface TBulkActionRequest {
  authentication: TV3Authentication;
  workspaceId: string;
  requestId: string;
  instance: string;
}

/** The caller and their read access to the workspace, which every route needs. */
const authorizeBulkActions = async ({
  authentication,
  workspaceId,
  requestId,
  instance,
}: TBulkActionRequest) => {
  const access = await requireSessionWorkspaceAccess(
    authentication,
    workspaceId,
    "read",
    requestId,
    instance
  );
  if (access instanceof Response) return { response: access };
  if (!authentication || !("user" in authentication)) {
    return { response: problemUnauthorized(requestId, "Session required", instance) };
  }
  return {
    response: null,
    organizationId: access.organizationId,
    scope: { workspaceId: access.workspaceId, requestedById: authentication.user.id },
  };
};

const getSelectionProblem = (surveyIds: string[]): string | null => {
  if (surveyIds.length === 0) return "Select at least one survey.";
  if (surveyIds.length > MAX_BULK_ACTION_SURVEYS) {
    return `Select at most ${MAX_BULK_ACTION_SURVEYS} surveys.`;
  }
  return new Set(surveyIds).size < surveyIds.length ? "Name each survey once." : null;
};

const isBulkActionAvailable = async (action: TSurveyBulkActionKind): Promise<boolean> =>
  Boolean(BULK_ACTION_ITEM_RUNNERS[action]) &&
  (action !== "export" || IS_STORAGE_CONFIGURED) &&
  getJobsQueueingConfig().enabled &&
  (await isNewReleaseWorkEnabled());

const problemBulkActionRunning = (requestId: string, instance: string) =>
  problemConflict(requestId, "A bulk action is still running. Wait until it has finished.", instance, {
    code: "bulk_action_running",
  });

export const startBulkActionOperation = async ({
  action,
  format,
  surveyIds,
  ...request
}: TBulkActionRequest & {
  action: TSurveyBulkActionKind;
  format: TSurveyExportFormat | undefined;
  surveyIds: string[];
}): Promise<Response> => {
  const { requestId, instance } = request;
  const access = await authorizeBulkActions(request);
  if (access.response) return access.response;

  const selectionProblem = getSelectionProblem(surveyIds);
  if (selectionProblem) return problemUnprocessableContent(requestId, selectionProblem, { instance });

  if (!(await isBulkActionAvailable(action))) {
    return problemConflict(requestId, "This bulk action is not available right now.", instance, {
      code: "bulk_action_unavailable",
    });
  }

  const { scope, organizationId } = access;
  const actor = { type: "user", id: scope.requestedById } as const;
  const [actorContext, canWrite] = await Promise.all([
    resolveSurveyActorContext(actor, organizationId),
    can(actor, "workspace.write", { type: "workspace", id: scope.workspaceId }),
  ]);
  const created = await createBulkAction({
    ...scope,
    action,
    exportFormat: format ?? null,
    surveyIds,
    visibleWhere: buildVisibleSurveyWhere(actorContext),
    writableWhere: canWrite ? buildWritableSurveyWhere(actorContext) : null,
  });
  if (!created) return problemBulkActionRunning(requestId, instance);

  try {
    await dispatchBulkAction(created);
  } catch (error) {
    logger.error(
      { bulkActionId: created.id, err: loggableError(error) },
      "Failed to queue bulk survey action"
    );
    const { id: bulkActionId, workspaceId, dispatchCount } = created;
    await failBulkAction({ bulkActionId, workspaceId, dispatchCount }, "enqueue_failed");
    return problemServiceUnavailable(
      requestId,
      "The bulk action could not be started. Try again shortly.",
      instance
    );
  }

  return successResponse(await getBulkAction({ ...scope, id: created.id }), { requestId, status: 202 });
};

export const previewBulkActionOperation = async ({
  surveyIds,
  ...request
}: TBulkActionRequest & { surveyIds: string[] }): Promise<Response> => {
  const { requestId, instance } = request;
  const access = await authorizeBulkActions(request);
  if (access.response) return access.response;

  const selectionProblem = getSelectionProblem(surveyIds);
  if (selectionProblem) return problemUnprocessableContent(requestId, selectionProblem, { instance });

  const { organizationId, scope } = access;
  const { workspaceId } = scope;
  const [actorContext, creativesAccess] = await Promise.all([
    resolveSurveyActorContext({ type: "user", id: scope.requestedById }, organizationId),
    getCreativesAccess({ organizationId, workspaceId }),
  ]);
  const surveys = await getBulkActionPreview({
    organizationId,
    workspaceId,
    surveyIds,
    visibleWhere: buildVisibleSurveyWhere(actorContext),
    includeCreatives: hasCreatives(creativesAccess),
  });
  return successResponse({ surveys }, { requestId, cache: "private, no-store" });
};

export const listBulkActionsOperation = async (request: TBulkActionRequest): Promise<Response> => {
  const access = await authorizeBulkActions(request);
  if (access.response) return access.response;
  return successResponse(await listBulkActions(access.scope), {
    requestId: request.requestId,
    cache: "private, no-store",
  });
};

export const updateBulkActionOperation = async ({
  bulkActionId,
  update,
  ...request
}: TBulkActionRequest & { bulkActionId: string; update: "seen" | "dismissed" }): Promise<Response> => {
  const { requestId, instance } = request;
  const access = await authorizeBulkActions(request);
  if (access.response) return access.response;

  const target = { ...access.scope, id: bulkActionId };
  const result = await (update === "seen" ? markBulkActionSeen(target) : dismissBulkAction(target));
  if (result === "not_found") return problemNotFound(requestId, "SurveyBulkAction", null, instance);
  if (result === "running") return problemBulkActionRunning(requestId, instance);
  return successResponse({ id: bulkActionId }, { requestId });
};

/**
 * A signed URL for a finished export's file. JSON rather than a redirect, because only a 2xx is audited as a
 * success, and this is the request that lets the file out.
 */
export const downloadBulkExportOperation = async ({
  bulkActionId,
  auditLog,
  ...request
}: TBulkActionRequest & { bulkActionId: string; auditLog?: TV3AuditLog }): Promise<Response> => {
  const { requestId, instance } = request;
  const access = await authorizeBulkActions(request);
  if (access.response) return access.response;

  const row = await getBulkExport({ ...access.scope, id: bulkActionId });
  if (!row) return problemNotFound(requestId, "SurveyBulkAction", null, instance);
  if (auditLog) {
    auditLog.organizationId = access.organizationId;
    auditLog.targetId = row.id;
  }

  if (row.status !== "completed" || !row.expiresAt) {
    return problemConflict(requestId, "This export is not ready to download.", instance, {
      code: "bulk_export_not_ready",
    });
  }
  const problemExpired = () =>
    problemGone(requestId, "This export has expired. Export the surveys again.", {
      instance,
      code: "bulk_export_expired",
    });
  if (!row.storageKey || row.expiresAt.getTime() <= Date.now()) return problemExpired();

  const signed = await getSignedDownloadUrl(row.storageKey, {
    expiresIn: BULK_EXPORT_DOWNLOAD_URL_TTL_SECONDS,
    responseContentDisposition: buildAttachmentContentDisposition(buildBulkExportFileName(row.createdAt)),
  });
  if (signed.ok) return successResponse({ url: signed.data }, { requestId, cache: "private, no-store" });

  // No retry brings a missing file back, so it reads as expired and the user exports again.
  if (signed.error.code === StorageErrorCode.FileNotFoundError) {
    logger.warn({ bulkActionId }, "Bulk export file is missing from storage");
    return problemExpired();
  }
  logger.error({ bulkActionId, err: loggableError(signed.error) }, "Failed to sign bulk export URL");
  return problemInternalError(requestId, "The download link could not be created. Try again.", instance);
};
