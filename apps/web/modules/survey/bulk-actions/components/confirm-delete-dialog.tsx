"use client";

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBulkActionPreview } from "@/modules/survey/bulk-actions/hooks/use-bulk-action-preview";
import { isDeleteConfirmed } from "@/modules/survey/bulk-actions/lib/delete-confirmation";
import { ConfirmationModal } from "@/modules/ui/components/confirmation-modal";
import { Input } from "@/modules/ui/components/input";
import { Label } from "@/modules/ui/components/label";
import type { TBulkConfirmationProps } from "./confirm-status-change-dialog";
import { ConfirmationDetails, SurveyNameList } from "./confirmation-details";

/** Confirms deleting the selected surveys for good: Delete stays locked until their number is typed. */
export const ConfirmDeleteDialog = ({
  workspaceId,
  plan,
  isStarting,
  onConfirm,
  onClose,
}: Readonly<TBulkConfirmationProps>) => {
  const { t } = useTranslation();
  const inputId = useId();
  const [typed, setTyped] = useState("");
  const count = plan.affected.length;
  const preview = useBulkActionPreview(
    workspaceId,
    plan.affected.map(({ id }) => id)
  );
  const warning = t("workspace.surveys.bulk_actions.delete_warning");

  return (
    <ConfirmationModal
      open
      setOpen={onClose}
      title={t("workspace.surveys.bulk_actions.confirm_delete_title", { count })}
      body={
        <div className="space-y-3 text-sm whitespace-normal">
          <div className="space-y-1">
            <p>{warning}</p>
            <SurveyNameList
              label={warning}
              surveys={plan.affected.map(({ id, name }) => ({ id, text: name }))}
            />
          </div>
          <ConfirmationDetails
            plan={plan}
            preview={preview}
            creativesText={t("workspace.surveys.bulk_actions.delete_creatives")}
          />
          <div className="space-y-2">
            <Label htmlFor={inputId}>
              {t("workspace.surveys.bulk_actions.delete_type_count", { count })}
            </Label>
            <Input
              id={inputId}
              inputMode="numeric"
              autoComplete="off"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
        </div>
      }
      buttonText={t("workspace.surveys.bulk_actions.confirm_delete", { count })}
      buttonVariant="destructive"
      isButtonDisabled={!isDeleteConfirmed(typed, count)}
      // Not before the affected creatives and exemptions are on screen, or known to be missing.
      buttonLoading={isStarting || preview.isPending}
      onConfirm={onConfirm}
    />
  );
};
