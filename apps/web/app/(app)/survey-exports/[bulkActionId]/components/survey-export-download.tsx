"use client";

import { DownloadIcon } from "lucide-react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { V3ApiError } from "@/modules/api/lib/v3-client";
import { useBulkExportDownload } from "@/modules/survey/bulk-actions/hooks/use-bulk-export-download";
import type { TRequesterExportStatus } from "@/modules/survey/bulk-actions/lib/requester-export";
import { Button } from "@/modules/ui/components/button";

type TDownloadState = TRequesterExportStatus | "started" | "not_available" | "download_failed";

const stateFromError = (error: Error): TDownloadState => {
  if (error instanceof V3ApiError) {
    if (error.code === "bulk_export_expired") return "expired";
    if (error.status === 403 || error.status === 404) return "not_available";
  }
  return "download_failed";
};

interface SurveyExportDownloadProps {
  bulkActionId: string;
  workspaceId: string;
  status: TRequesterExportStatus;
  exportedCount: number;
  /** Formatted on the server, in the organization's time zone, as in the email. */
  expiryDate: string;
}

/** Offers the download, or says why there is none. */
export const SurveyExportDownload = ({
  bulkActionId,
  workspaceId,
  status,
  exportedCount,
  expiryDate,
}: Readonly<SurveyExportDownloadProps>) => {
  const { t } = useTranslation();
  const download = useBulkExportDownload(workspaceId);

  let state: TDownloadState = status;
  if (download.isSuccess) state = "started";
  if (download.isError) state = stateFromError(download.error);

  const messages: Record<TDownloadState, string> = {
    ready: t("workspace.surveys.bulk_actions.export_page_ready", { count: exportedCount, date: expiryDate }),
    started: t("workspace.surveys.bulk_actions.export_page_started"),
    expired: t("workspace.surveys.bulk_actions.export_page_expired"),
    failed: t("workspace.surveys.bulk_actions.export_page_failed"),
    not_ready: t("workspace.surveys.bulk_actions.export_page_not_ready"),
    not_available: t("workspace.surveys.bulk_actions.export_page_not_available"),
    download_failed: t("workspace.surveys.bulk_actions.download_failed"),
  };

  return (
    <div className="flex flex-col gap-4">
      <output className="text-sm text-slate-700">{messages[state]}</output>
      <div className="flex flex-wrap gap-2">
        {(state === "ready" || state === "started" || state === "download_failed") && (
          <Button size="sm" loading={download.isPending} onClick={() => download.mutate(bulkActionId)}>
            <DownloadIcon />
            {t("workspace.surveys.bulk_actions.download")}
          </Button>
        )}
        <Button size="sm" variant="secondary" asChild>
          <Link href={`/workspaces/${workspaceId}/surveys`}>
            {t("workspace.surveys.bulk_actions.export_page_open_surveys")}
          </Link>
        </Button>
      </div>
    </div>
  );
};
