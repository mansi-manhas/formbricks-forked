import "server-only";
import type { TSurveyStatus } from "@formbricks/types/surveys/types";
import type { TV3Authentication } from "@/app/api/v3/lib/types";
import { runArchive } from "./run-archive";
import { runDelete } from "./run-delete";
import { runStatusChange } from "./run-status-change";
import type { TSurveyBulkActionItemResult, TSurveyBulkActionKind } from "./types";

export interface TBulkActionRunnerItem {
  surveyId: string;
  /** The survey as the worker read it when it checked that the action applies. */
  survey: { status: TSurveyStatus; updatedAt: Date };
  bulkActionId: string;
  workspaceId: string;
  /** The requester, so every change is authorized and audited as theirs. */
  authentication: NonNullable<TV3Authentication>;
}

/** Carries out one action on one survey, through the operation the row menu uses. */
export type TBulkActionItemRunner = (item: TBulkActionRunnerItem) => Promise<TSurveyBulkActionItemResult>;

export type TBulkActionItemRunners = Partial<Record<TSurveyBulkActionKind, TBulkActionItemRunner>>;

export const BULK_ACTION_ITEM_RUNNERS: TBulkActionItemRunners = {
  pause: runStatusChange("paused"),
  close: runStatusChange("completed"),
  archive: runArchive,
  delete: runDelete,
};
