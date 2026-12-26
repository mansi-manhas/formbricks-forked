"use client";

import { useTranslation } from "react-i18next";
import type { TBulkActionPlan } from "@/modules/survey/bulk-actions/lib/eligibility";
import { getReasonText } from "@/modules/survey/bulk-actions/lib/texts";
import type { TSurveyBulkActionPreview } from "@/modules/survey/bulk-actions/lib/types";
import { Alert, AlertDescription } from "@/modules/ui/components/alert";
import { LinkedItemsAlert } from "@/modules/ui/components/linked-items-alert";

/** A list of survey names that scrolls once it gets long. */
export const SurveyNameList = ({
  surveys,
  label,
}: Readonly<{ surveys: { id: string; text: string }[]; label: string }>) => (
  <ul
    aria-label={label}
    // Scrolls, so it takes focus: a keyboard has no other way to reach the names further down.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- see above
    tabIndex={0}
    className="max-h-40 list-disc overflow-y-auto rounded-md border border-slate-200 py-2 pr-3 pl-7 text-slate-700">
    {surveys.map(({ id, text }) => (
      <li key={id} className="wrap-anywhere">
        {text}
      </li>
    ))}
  </ul>
);

/** The part every confirmation shares: the creatives it affects, and the surveys it will leave alone. */
export const ConfirmationDetails = ({
  plan,
  preview,
  creativesText,
}: Readonly<{
  plan: TBulkActionPlan;
  preview: { data: TSurveyBulkActionPreview[] | undefined; isError: boolean };
  creativesText: string;
}>) => {
  const { t } = useTranslation();
  const surveys = preview.data ?? [];
  const names = surveys.flatMap(({ creatives }) => creatives.map(({ name }) => name));
  const moreCount = surveys.reduce((sum, { creativeCount }) => sum + creativeCount, 0) - names.length;
  const skippedTitle = t("workspace.surveys.bulk_actions.skipped_title", { count: plan.skipped.length });

  return (
    <>
      <LinkedItemsAlert
        title={t("workspace.surveys.bulk_actions.creatives_title")}
        description={creativesText}
        className="max-h-48 overflow-y-auto"
        names={
          moreCount > 0
            ? [...names, t("workspace.surveys.bulk_actions.creatives_more", { count: moreCount })]
            : names
        }
      />
      {preview.isError && (
        <Alert variant="warning" size="small" alertRole="status">
          <AlertDescription className="whitespace-normal">
            {t("workspace.surveys.bulk_actions.preview_failed")}
          </AlertDescription>
        </Alert>
      )}
      {plan.skipped.length > 0 && (
        <div className="space-y-1">
          <p className="font-medium">{skippedTitle}</p>
          <SurveyNameList
            label={skippedTitle}
            surveys={plan.skipped.map(({ survey, reason }) => ({
              id: survey.id,
              text: `${survey.name} · ${getReasonText(reason, t)}`,
            }))}
          />
        </div>
      )}
    </>
  );
};
