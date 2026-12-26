"use client";

import type { TFunction } from "i18next";
import toast from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { getV3ApiErrorMessage } from "@/modules/api/lib/v3-client";
import type { useBulkActions } from "@/modules/survey/bulk-actions/hooks/use-bulk-actions";
import { getBulkActionProgress, summarizeBulkAction } from "@/modules/survey/bulk-actions/lib/result-summary";
import {
  type TSurveyBulkChange,
  getDoneText,
  getReasonText,
  getRunningText,
} from "@/modules/survey/bulk-actions/lib/texts";
import type { TSurveyBulkAction, TSurveyBulkActionIssue } from "@/modules/survey/bulk-actions/lib/types";
import { Alert, AlertButton, AlertDescription, AlertTitle } from "@/modules/ui/components/alert";
import { LoadingSpinner } from "@/modules/ui/components/loading-spinner";
import { ProgressBar } from "@/modules/ui/components/progress-bar";

type TBulkChange = TSurveyBulkAction & { action: TSurveyBulkChange };

const isChange = (action: TSurveyBulkAction): action is TBulkChange => action.action !== "export";
const isFinished = ({ status }: TSurveyBulkAction) => status === "completed" || status === "failed";

const getResultText = (action: TBulkChange, t: TFunction): string => {
  const { skippedCount, failedCount } = summarizeBulkAction(action);
  return [
    getDoneText(action.action, action.succeededCount, t),
    skippedCount > 0 && t("workspace.surveys.bulk_actions.skipped_count", { count: skippedCount }),
    failedCount > 0 && t("workspace.surveys.bulk_actions.failed_count", { count: failedCount }),
  ]
    .filter(Boolean)
    .join(" · ");
};

const RunningAction = ({ action }: Readonly<{ action: TBulkChange }>) => {
  const { t } = useTranslation();
  return (
    <div
      className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3"
      data-testid="survey-bulk-action-running">
      <div className="shrink-0">
        <LoadingSpinner className="m-0 size-4" />
      </div>
      <span className="shrink-0 text-sm font-medium text-slate-900">
        {getRunningText(action.action, action.doneCount, action.totalCount, t)}
      </span>
      <ProgressBar progress={getBulkActionProgress(action)} barColor="bg-brand-dark" height={2} />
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
  action,
  dismiss,
}: Readonly<{ action: TBulkChange; dismiss: ReturnType<typeof useBulkActions>["dismiss"] }>) => {
  const { t, i18n } = useTranslation();
  const { tone, groups } = summarizeBulkAction(action);
  const handleDismiss = () =>
    dismiss.mutate(action.id, {
      onError: (error) =>
        toast.error(getV3ApiErrorMessage(error, t("workspace.surveys.bulk_actions.dismiss_failed"))),
    });

  return (
    <Alert variant={tone} alertRole="none" data-testid="survey-bulk-action-result">
      <AlertTitle>{getResultText(action, t)}</AlertTitle>
      {groups.length > 0 && (
        <AlertDescription className="max-h-48 overflow-y-auto whitespace-normal">
          {groups.map(({ reason, issues }) => (
            <span key={reason} className="block wrap-anywhere">
              <span className="font-medium">{getReasonText(reason, t)}:</span>{" "}
              {issues.map((issue) => describeIssue(issue, i18n.language, t)).join(", ")}
            </span>
          ))}
        </AlertDescription>
      )}
      <AlertButton loading={dismiss.isPending && dismiss.variables === action.id} onClick={handleDismiss}>
        {t("workspace.surveys.bulk_actions.dismiss")}
      </AlertButton>
    </Alert>
  );
};

/** The user's running bulk action and the results they have not dismissed, above the Survey list. */
export const BulkActionStatus = ({
  actions,
  selectedCount,
  dismiss,
}: Readonly<{
  actions: TSurveyBulkAction[];
  selectedCount: number;
  dismiss: ReturnType<typeof useBulkActions>["dismiss"];
}>) => {
  const { t } = useTranslation();
  const changes = actions.filter(isChange);
  const [latest] = changes;
  const latestText = latest && isFinished(latest) ? getResultText(latest, t) : null;

  return (
    <>
      {/* The start and the result, but not every step in between. */}
      <p className="sr-only" aria-live="polite">
        {latest && (latestText ?? t("workspace.surveys.bulk_actions.started"))}
      </p>
      <p className="sr-only" aria-live="polite">
        {selectedCount > 0 && t("workspace.surveys.bulk_actions.selected_count", { count: selectedCount })}
      </p>
      {changes.map((action) =>
        isFinished(action) ? (
          <FinishedAction key={action.id} action={action} dismiss={dismiss} />
        ) : (
          <RunningAction key={action.id} action={action} />
        )
      )}
    </>
  );
};
