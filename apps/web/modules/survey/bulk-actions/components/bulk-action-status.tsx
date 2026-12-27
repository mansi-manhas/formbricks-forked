"use client";

import type { TFunction } from "i18next";
import { DownloadIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import toast from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { useOrganization } from "@/app/(app)/workspaces/[workspaceId]/context/workspace-context";
import { getV3ApiErrorMessage } from "@/modules/api/lib/v3-client";
import type { useBulkActions } from "@/modules/survey/bulk-actions/hooks/use-bulk-actions";
import { useBulkExportDownload } from "@/modules/survey/bulk-actions/hooks/use-bulk-export-download";
import { formatExportExpiry } from "@/modules/survey/bulk-actions/lib/export-expiry";
import { getBulkActionProgress, summarizeBulkAction } from "@/modules/survey/bulk-actions/lib/result-summary";
import { getDoneText, getReasonText, getRunningText } from "@/modules/survey/bulk-actions/lib/texts";
import {
  type TSurveyBulkAction,
  type TSurveyBulkActionIssue,
  isBulkActionActive,
} from "@/modules/survey/bulk-actions/lib/types";
import { Alert, AlertDescription, AlertTitle } from "@/modules/ui/components/alert";
import { Button } from "@/modules/ui/components/button";
import { LoadingSpinner } from "@/modules/ui/components/loading-spinner";
import { ProgressBar } from "@/modules/ui/components/progress-bar";
import { useBeforeUnloadPrompt } from "@/modules/ui/hooks/use-before-unload-prompt";

const getResultText = (action: TSurveyBulkAction, t: TFunction): string => {
  const { skippedCount, failedCount } = summarizeBulkAction(action);
  return [
    getDoneText(action.action, action.succeededCount, t),
    skippedCount > 0 && t("workspace.surveys.bulk_actions.skipped_count", { count: skippedCount }),
    failedCount > 0 && t("workspace.surveys.bulk_actions.failed_count", { count: failedCount }),
  ]
    .filter(Boolean)
    .join(" · ");
};

const RunningAction = ({ action }: Readonly<{ action: TSurveyBulkAction }>) => {
  const { t } = useTranslation();
  return (
    <div
      className="space-y-1 rounded-lg border border-slate-200 bg-white px-4 py-3"
      data-testid="survey-bulk-action-running">
      <div className="flex items-center gap-3">
        <div className="shrink-0">
          <LoadingSpinner className="m-0 size-4" />
        </div>
        <span className="shrink-0 text-sm font-medium text-slate-900">
          {getRunningText(action.action, action.doneCount, action.totalCount, t)}
        </span>
        <ProgressBar progress={getBulkActionProgress(action)} barColor="bg-brand-dark" height={2} />
      </div>
      {action.action === "export" && (
        <p className="text-sm text-slate-500">{t("workspace.surveys.bulk_actions.export_continues")}</p>
      )}
    </div>
  );
};

const describeIssue = (issue: TSurveyBulkActionIssue, locale: string, t: TFunction): string => {
  const name = issue.surveyName ?? t("workspace.surveys.bulk_actions.unavailable_survey");
  if (!issue.blockers) return name;
  const { names, total } = issue.blockers;
  const more = total - names.length;
  const creatives =
    more > 0 ? [...names, t("workspace.surveys.bulk_actions.creatives_more", { count: more })] : names;
  return `${name} (${new Intl.ListFormat(locale, { type: "conjunction" }).format(creatives)})`;
};

const FinishedAction = ({
  workspaceId,
  action,
  dismiss,
}: Readonly<{
  workspaceId: string;
  action: TSurveyBulkAction;
  dismiss: ReturnType<typeof useBulkActions>["dismiss"];
}>) => {
  const { t, i18n } = useTranslation();
  const { organization } = useOrganization();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const { tone, groups } = summarizeBulkAction(action);
  const download = useBulkExportDownload(workspaceId);
  const file = action.download;
  const handleDismiss = () =>
    dismiss.mutate(action.id, {
      onError: (error) =>
        toast.error(getV3ApiErrorMessage(error, t("workspace.surveys.bulk_actions.dismiss_failed"))),
    });

  const handleDownload = () =>
    download.mutate(action.id, {
      onError: (error) =>
        toast.error(getV3ApiErrorMessage(error, t("workspace.surveys.bulk_actions.download_failed"))),
    });

  return (
    <Alert variant={tone} alertRole="none" data-testid="survey-bulk-action-result">
      <AlertTitle>{getResultText(action, t)}</AlertTitle>
      {(groups.length > 0 || file) && (
        <AlertDescription className="max-h-48 overflow-y-auto whitespace-normal">
          {file && (
            <span className="block">
              {file.expired
                ? t("workspace.surveys.bulk_actions.export_expired")
                : t("workspace.surveys.bulk_actions.export_expires", {
                    date: formatExportExpiry(new Date(file.expiresAt), locale, organization?.displayTimeZone),
                  })}
            </span>
          )}
          {groups.map(({ reason, issues }) => (
            <span key={reason} className="block wrap-anywhere">
              <span className="font-medium">{getReasonText(reason, t)}:</span>{" "}
              {issues.map((issue) => describeIssue(issue, locale, t)).join(", ")}
            </span>
          ))}
        </AlertDescription>
      )}
      {/* Where AlertButton puts its button, which holds only one. */}
      <div className="col-start-2 row-span-2 row-start-1 flex items-center gap-2 self-end">
        {file && !file.expired && (
          <Button variant="secondary" loading={download.isPending} onClick={handleDownload}>
            <DownloadIcon />
            {t("workspace.surveys.bulk_actions.download")}
          </Button>
        )}
        <Button
          variant="secondary"
          loading={dismiss.isPending && dismiss.variables === action.id}
          onClick={handleDismiss}>
          {t("workspace.surveys.bulk_actions.dismiss")}
        </Button>
      </div>
    </Alert>
  );
};

/** The user's running bulk action and the results they have not dismissed, above the Survey list. */
export const BulkActionStatus = ({
  workspaceId,
  actions,
  selectedCount,
  dismiss,
}: Readonly<{
  workspaceId: string;
  actions: TSurveyBulkAction[];
  selectedCount: number;
  dismiss: ReturnType<typeof useBulkActions>["dismiss"];
}>) => {
  const { t } = useTranslation();
  const [latest] = actions;
  const latestText = latest && !isBulkActionActive(latest.status) ? getResultText(latest, t) : null;

  // Nothing is lost by leaving, but the download is easier to get by staying.
  useBeforeUnloadPrompt(() =>
    actions.some(({ action, status }) => action === "export" && isBulkActionActive(status))
  );

  // Finishing removes the selection's buttons, and Dismiss removes itself. Whoever used one with the keyboard
  // goes on from here, not from the top of the page.
  const announcement = useRef<HTMLParagraphElement>(null);
  const shownBefore = useRef({ selected: 0, actions: 0 });
  const actionCount = actions.length;
  useEffect(() => {
    const before = shownBefore.current;
    shownBefore.current = { selected: selectedCount, actions: actionCount };
    const hasControlGone = selectedCount < before.selected || actionCount < before.actions;
    if (hasControlGone && document.activeElement === document.body) {
      announcement.current?.focus({ preventScroll: true });
    }
  }, [actionCount, selectedCount]);

  return (
    <>
      {/* The start and the result, but not every step in between. */}
      <p ref={announcement} tabIndex={-1} className="sr-only" aria-live="polite">
        {latest && (latestText ?? t("workspace.surveys.bulk_actions.started"))}
      </p>
      <p className="sr-only" aria-live="polite">
        {selectedCount > 0 && t("workspace.surveys.bulk_actions.selected_count", { count: selectedCount })}
      </p>
      {actions.map((action) =>
        isBulkActionActive(action.status) ? (
          <RunningAction key={action.id} action={action} />
        ) : (
          <FinishedAction key={action.id} workspaceId={workspaceId} action={action} dismiss={dismiss} />
        )
      )}
    </>
  );
};
