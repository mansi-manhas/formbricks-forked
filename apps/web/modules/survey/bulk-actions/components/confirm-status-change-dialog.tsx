"use client";

import { useTranslation } from "react-i18next";
import { useBulkActionPreview } from "@/modules/survey/bulk-actions/hooks/use-bulk-action-preview";
import type { TBulkActionPlan } from "@/modules/survey/bulk-actions/lib/eligibility";
import { ConfirmationModal } from "@/modules/ui/components/confirmation-modal";
import { ConfirmationDetails } from "./confirmation-details";

export interface TBulkConfirmationProps {
  workspaceId: string;
  plan: TBulkActionPlan;
  isStarting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Confirms pausing or closing the selected surveys. Mount it only while it is open. */
export const ConfirmStatusChangeDialog = ({
  action,
  workspaceId,
  plan,
  isStarting,
  onConfirm,
  onClose,
}: Readonly<TBulkConfirmationProps & { action: "pause" | "close" }>) => {
  const { t } = useTranslation();
  const count = plan.affected.length;
  const preview = useBulkActionPreview(
    workspaceId,
    plan.affected.map(({ id }) => id)
  );
  const copy = {
    pause: {
      title: t("workspace.surveys.bulk_actions.confirm_pause_title", { count }),
      description: t("workspace.surveys.bulk_actions.pause_description"),
      button: t("workspace.surveys.bulk_actions.confirm_pause", { count }),
      creatives: t("workspace.surveys.bulk_actions.pause_creatives"),
    },
    close: {
      title: t("workspace.surveys.bulk_actions.confirm_close_title", { count }),
      description: t("workspace.surveys.bulk_actions.close_description"),
      button: t("workspace.surveys.bulk_actions.confirm_close", { count }),
      creatives: t("workspace.surveys.bulk_actions.close_creatives"),
    },
  }[action];

  return (
    <ConfirmationModal
      open
      setOpen={onClose}
      title={copy.title}
      description={copy.description}
      body={
        <div className="space-y-3 text-sm whitespace-normal">
          <ConfirmationDetails plan={plan} preview={preview} creativesText={copy.creatives} />
        </div>
      }
      buttonText={copy.button}
      // Not before the affected creatives and exemptions are on screen, or known to be missing.
      buttonLoading={isStarting || preview.isPending}
      onConfirm={onConfirm}
    />
  );
};
