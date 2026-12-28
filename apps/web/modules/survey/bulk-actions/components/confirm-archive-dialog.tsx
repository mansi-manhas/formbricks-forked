"use client";

import { useTranslation } from "react-i18next";
import { useOrganization } from "@/app/(app)/workspaces/[workspaceId]/context/workspace-context";
import { getReportingTimeZone } from "@/lib/date-ranges";
import { formatRetentionDate } from "@/modules/ee/data-retention/lib/display";
import { useBulkActionPreview } from "@/modules/survey/bulk-actions/hooks/use-bulk-action-preview";
import { ConfirmationModal } from "@/modules/ui/components/confirmation-modal";
import type { TBulkConfirmationProps } from "./confirm-status-change-dialog";
import { ConfirmationDetails, SurveyNameList } from "./confirmation-details";

/** Confirms archiving the selected surveys: which ones stop, and when their data goes. */
export const ConfirmArchiveDialog = ({
  workspaceId,
  plan,
  isStarting,
  onConfirm,
  onClose,
}: Readonly<TBulkConfirmationProps>) => {
  const { t, i18n } = useTranslation();
  const { organization } = useOrganization();
  const count = plan.affected.length;
  const activeCount = plan.affected.filter(({ status }) => status === "inProgress").length;
  const preview = useBulkActionPreview(
    workspaceId,
    plan.affected.map(({ id }) => id)
  );

  const locale = i18n.resolvedLanguage ?? i18n.language ?? "en-US";
  const timeZone = getReportingTimeZone(organization?.displayTimeZone);
  const nameById = new Map(plan.affected.map(({ id, name }) => [id, name]));
  const exempt = (preview.data ?? []).flatMap(({ surveyId, retentionExemptUntil }) =>
    retentionExemptUntil
      ? {
          id: surveyId,
          text: t("workspace.surveys.bulk_actions.archive_exemption_item", {
            name: nameById.get(surveyId) ?? "",
            date: formatRetentionDate(retentionExemptUntil, locale, timeZone),
          }),
        }
      : []
  );
  const exemptionsText = t("workspace.surveys.bulk_actions.archive_exemptions");

  return (
    <ConfirmationModal
      open
      setOpen={onClose}
      title={t("workspace.surveys.bulk_actions.confirm_archive_title", { count })}
      description={t("workspace.surveys.bulk_actions.archive_description")}
      body={
        <div className="space-y-3 text-sm whitespace-normal">
          {activeCount > 0 && (
            <p>{t("workspace.surveys.bulk_actions.archive_active_stop", { count: activeCount })}</p>
          )}
          <p>{t("workspace.surveys.bulk_actions.archive_deletion_warning")}</p>
          {exempt.length > 0 && (
            <div className="space-y-1">
              <p>{exemptionsText}</p>
              <SurveyNameList label={exemptionsText} surveys={exempt} />
            </div>
          )}
          <ConfirmationDetails
            plan={plan}
            preview={preview}
            creativesText={t("workspace.surveys.bulk_actions.archive_creatives")}
          />
        </div>
      }
      buttonText={t("workspace.surveys.bulk_actions.confirm_archive", { count })}
      // Not before the affected creatives and exemptions are on screen, or known to be missing.
      buttonLoading={isStarting || preview.isPending}
      onConfirm={onConfirm}
    />
  );
};
