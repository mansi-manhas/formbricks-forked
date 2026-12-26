"use client";

import { useMutation } from "@tanstack/react-query";
import { getBulkExportDownloadUrl } from "@/modules/survey/bulk-actions/lib/api-client";

/**
 * Downloads an export by going to a fresh signed URL, so the browser fetches the file from storage itself.
 * A mutation, not a query: every call is recorded as an export.
 */
export const useBulkExportDownload = (workspaceId: string) =>
  useMutation({
    mutationFn: (bulkActionId: string) => getBulkExportDownloadUrl({ workspaceId, bulkActionId }),
    onSuccess: ({ url }) => window.location.assign(url),
  });
