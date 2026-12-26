"use client";

import { useQuery } from "@tanstack/react-query";
import { getBulkActionPreview } from "@/modules/survey/bulk-actions/lib/api-client";
import { bulkActionKeys } from "@/modules/survey/bulk-actions/lib/query";

/** The creatives and exemptions of the surveys a confirmation is about, read anew each time it opens. */
export const useBulkActionPreview = (workspaceId: string, surveyIds: string[]) =>
  useQuery({
    queryKey: bulkActionKeys.preview(workspaceId, surveyIds),
    queryFn: ({ signal }) => getBulkActionPreview({ workspaceId, surveyIds }, signal),
    select: ({ surveys }) => surveys,
    staleTime: 0,
    gcTime: 0,
  });
