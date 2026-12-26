"use client";

import { ArchiveIcon, CircleCheckIcon, LockIcon, type LucideIcon, PauseIcon, TrashIcon } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { getV3ApiErrorMessage } from "@/modules/api/lib/v3-client";
import type { useBulkActions } from "@/modules/survey/bulk-actions/hooks/use-bulk-actions";
import { MAX_BULK_ACTION_SURVEYS } from "@/modules/survey/bulk-actions/lib/constants";
import {
  type TBulkActionPlan,
  type TBulkActionSelectedSurvey,
  planBulkAction,
} from "@/modules/survey/bulk-actions/lib/eligibility";
import { type TSurveyBulkChange, getUnavailableText } from "@/modules/survey/bulk-actions/lib/texts";
import { Button } from "@/modules/ui/components/button";
import { TooltipRenderer } from "@/modules/ui/components/tooltip";
import { ConfirmArchiveDialog } from "./confirm-archive-dialog";
import { ConfirmDeleteDialog } from "./confirm-delete-dialog";
import { ConfirmStatusChangeDialog } from "./confirm-status-change-dialog";

interface BulkActionBarProps {
  workspaceId: string;
  surveys: TBulkActionSelectedSurvey[];
  isRunning: boolean;
  start: ReturnType<typeof useBulkActions>["start"];
  onClear: () => void;
}

const BulkActionButton = ({
  label,
  Icon,
  unavailableText,
  onClick,
}: Readonly<{ label: string; Icon: LucideIcon; unavailableText: string | null; onClick: () => void }>) => (
  <TooltipRenderer shouldRender={unavailableText !== null} tooltipContent={unavailableText}>
    {/* aria-disabled rather than disabled: it keeps its focus, so a keyboard user can read the reason. */}
    <Button
      variant="secondary"
      size="sm"
      aria-disabled={unavailableText !== null || undefined}
      onClick={() => {
        if (unavailableText === null) onClick();
      }}>
      {unavailableText === null ? <Icon /> : <LockIcon />}
      {label}
    </Button>
  </TooltipRenderer>
);

/** What can be done with the selected surveys. It takes the place of the list's toolbar controls. */
export const BulkActionBar = ({
  workspaceId,
  surveys,
  isRunning,
  start,
  onClear,
}: Readonly<BulkActionBarProps>) => {
  const { t } = useTranslation();
  // The plan is kept from the click on, so a refetch behind the dialog can't change what it asks.
  const [confirming, setConfirming] = useState<{ action: TSurveyBulkChange; plan: TBulkActionPlan } | null>(
    null
  );

  const handleConfirm = () => {
    if (!confirming) return;
    const { action, plan } = confirming;
    // Skipped surveys go along, so the result names them too.
    const surveyIds = [...plan.affected, ...plan.skipped.map(({ survey }) => survey)].map(({ id }) => id);
    start.mutate(
      { workspaceId, action, surveyIds },
      {
        onSuccess: () => setConfirming(null),
        onError: (error) =>
          toast.error(getV3ApiErrorMessage(error, t("workspace.surveys.bulk_actions.start_failed"))),
      }
    );
  };

  const actions: { action: TSurveyBulkChange; label: string; Icon: LucideIcon }[] = [
    { action: "pause", label: t("workspace.surveys.bulk_actions.pause"), Icon: PauseIcon },
    { action: "close", label: t("workspace.surveys.bulk_actions.close"), Icon: CircleCheckIcon },
    { action: "archive", label: t("workspace.surveys.bulk_actions.archive"), Icon: ArchiveIcon },
    { action: "delete", label: t("common.delete"), Icon: TrashIcon },
  ];
  const dialogProps = {
    workspaceId,
    isStarting: start.isPending,
    onConfirm: handleConfirm,
    onClose: () => setConfirming(null),
  };

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="survey-bulk-action-bar">
      <span className="text-sm font-medium text-slate-900">
        {t("workspace.surveys.bulk_actions.selected_count", { count: surveys.length })}
      </span>
      <Button variant="ghost" size="sm" onClick={onClear}>
        {t("common.clear_selection")}
      </Button>
      {actions.map(({ action, label, Icon }) => {
        const plan = planBulkAction(action, surveys);
        const reasonText = plan.unavailableReason ? getUnavailableText(plan.unavailableReason, t) : null;
        return (
          <BulkActionButton
            key={action}
            label={label}
            Icon={Icon}
            unavailableText={isRunning ? t("workspace.surveys.bulk_actions.unavailable_running") : reasonText}
            onClick={() => setConfirming({ action, plan })}
          />
        );
      })}
      {surveys.length >= MAX_BULK_ACTION_SURVEYS && (
        <span className="text-sm text-slate-500">
          {t("workspace.surveys.bulk_actions.selection_limit", { max: MAX_BULK_ACTION_SURVEYS })}
        </span>
      )}
      {(confirming?.action === "pause" || confirming?.action === "close") && (
        <ConfirmStatusChangeDialog {...dialogProps} action={confirming.action} plan={confirming.plan} />
      )}
      {confirming?.action === "archive" && <ConfirmArchiveDialog {...dialogProps} plan={confirming.plan} />}
      {confirming?.action === "delete" && <ConfirmDeleteDialog {...dialogProps} plan={confirming.plan} />}
    </div>
  );
};
