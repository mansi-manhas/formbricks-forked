import type { TFunction } from "i18next";
import type { TSurveyBulkActionIssue, TSurveyBulkActionKind, TSurveyBulkActionSkipReason } from "./types";

/** The actions that change surveys, and so are confirmed first. */
export type TSurveyBulkChange = Exclude<TSurveyBulkActionKind, "export">;

/** Why Export cannot be used now. Missing file storage comes first: waiting won't fix it. */
export const getExportUnavailableText = (
  { isStorageConfigured, isRunning }: { isStorageConfigured: boolean; isRunning: boolean },
  t: TFunction
): string | null => {
  if (!isStorageConfigured) return t("common.file_storage_not_set_up");
  return isRunning ? t("workspace.surveys.bulk_actions.unavailable_running") : null;
};

export const getRunningText = (action: TSurveyBulkActionKind, done: number, total: number, t: TFunction) => {
  switch (action) {
    case "pause":
      return t("workspace.surveys.bulk_actions.running_pause", { done, total });
    case "close":
      return t("workspace.surveys.bulk_actions.running_close", { done, total });
    case "archive":
      return t("workspace.surveys.bulk_actions.running_archive", { done, total });
    case "delete":
      return t("workspace.surveys.bulk_actions.running_delete", { done, total });
    case "export":
      return t("workspace.surveys.bulk_actions.running_export", { done, total });
  }
  throw new Error("Unhandled bulk action", { cause: action satisfies never });
};

export const getDoneText = (action: TSurveyBulkActionKind, count: number, t: TFunction): string => {
  switch (action) {
    case "pause":
      return t("workspace.surveys.bulk_actions.done_pause", { count });
    case "close":
      return t("workspace.surveys.bulk_actions.done_close", { count });
    case "archive":
      return t("workspace.surveys.bulk_actions.done_archive", { count });
    case "delete":
      return t("workspace.surveys.bulk_actions.done_delete", { count });
    case "export":
      return t("workspace.surveys.bulk_actions.done_export", { count });
  }
  throw new Error("Unhandled bulk action", { cause: action satisfies never });
};

export const getReasonText = (reason: TSurveyBulkActionIssue["reason"], t: TFunction): string => {
  switch (reason) {
    case "not_applicable":
      return t("workspace.surveys.bulk_actions.reason_not_applicable");
    case "already_archived":
      return t("workspace.surveys.bulk_actions.reason_already_archived");
    case "read_only":
      return t("workspace.surveys.bulk_actions.reason_read_only");
    case "forbidden":
      return t("workspace.surveys.bulk_actions.reason_forbidden");
    case "not_found":
      return t("workspace.surveys.bulk_actions.reason_not_found");
    case "changed":
      return t("workspace.surveys.bulk_actions.reason_changed");
    case "linked_creatives":
      return t("workspace.surveys.bulk_actions.reason_linked_creatives");
    case "interrupted":
      return t("workspace.surveys.bulk_actions.reason_interrupted");
    case "unexpected":
      return t("workspace.surveys.bulk_actions.reason_unexpected");
  }
  throw new Error("Unhandled bulk action reason", { cause: reason satisfies never });
};

export const getUnavailableText = (reason: TSurveyBulkActionSkipReason, t: TFunction): string => {
  switch (reason) {
    case "not_applicable":
      return t("workspace.surveys.bulk_actions.unavailable_not_applicable");
    case "already_archived":
      return t("workspace.surveys.bulk_actions.unavailable_already_archived");
    case "read_only":
      return t("workspace.surveys.bulk_actions.unavailable_read_only");
  }
  throw new Error("Unhandled bulk action reason", { cause: reason satisfies never });
};
