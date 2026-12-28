import { getApiData, sendApiRequest } from "@/modules/api/lib/internal-api-client";
import type { TSurveyExportFormat } from "@/modules/survey/export/lib/formats";
import type { TSurveyBulkAction, TSurveyBulkActionKind, TSurveyBulkActionPreview } from "./types";

/** The Survey list's calls to `/api/internal/workspaces/{workspaceId}/survey-bulk-actions`. */
const bulkActionsPath = (workspaceId: string, path = "") =>
  `/api/internal/workspaces/${encodeURIComponent(workspaceId)}/survey-bulk-actions${path}`;

export const listBulkActions = (workspaceId: string, signal?: AbortSignal) =>
  getApiData<TSurveyBulkAction[]>(bulkActionsPath(workspaceId), { signal });

export const startBulkAction = ({
  workspaceId,
  ...body
}: {
  workspaceId: string;
  action: TSurveyBulkActionKind;
  format?: TSurveyExportFormat;
  surveyIds: string[];
}) => sendApiRequest<TSurveyBulkAction>(bulkActionsPath(workspaceId), { method: "POST", body });

export const getBulkActionPreview = (
  { workspaceId, surveyIds }: { workspaceId: string; surveyIds: string[] },
  signal?: AbortSignal
) =>
  sendApiRequest<{ surveys: TSurveyBulkActionPreview[] }>(bulkActionsPath(workspaceId, "/previews"), {
    method: "POST",
    body: { surveyIds },
    signal,
  });

export const getBulkExportDownloadUrl = ({
  workspaceId,
  bulkActionId,
}: {
  workspaceId: string;
  bulkActionId: string;
}) =>
  getApiData<{ url: string }>(bulkActionsPath(workspaceId, `/${encodeURIComponent(bulkActionId)}/download`));

export const updateBulkAction = ({
  workspaceId,
  bulkActionId,
  update,
}: {
  workspaceId: string;
  bulkActionId: string;
  update: "seen" | "dismissed";
}) =>
  sendApiRequest<{ id: string }>(bulkActionsPath(workspaceId, `/${encodeURIComponent(bulkActionId)}`), {
    method: "PATCH",
    body: { [update]: true },
  });
