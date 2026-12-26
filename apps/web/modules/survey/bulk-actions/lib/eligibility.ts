import type { TSurveyStatus } from "@formbricks/types/surveys/types";
import { getSurveyStatusActions } from "@/modules/survey/lib/status-change";
import type { TSurveyBulkActionKind, TSurveyBulkActionSkipReason } from "./types";

interface TBulkActionSurvey {
  status: TSurveyStatus;
  archivedAt?: Date | string | null;
}

/**
 * Why a bulk action leaves a survey alone, or null when it applies. The confirmation counts with it and
 * the worker decides with it, so both follow the changes the row menu offers.
 */
export const getBulkActionSkipReason = (
  action: TSurveyBulkActionKind,
  survey: TBulkActionSurvey,
  canWrite: boolean
): TSurveyBulkActionSkipReason | null => {
  if (action === "export") return null;
  if (!canWrite) return "read_only";
  if (action === "delete") return null;
  if (survey.archivedAt) return "already_archived";
  if (action === "archive") return null;
  return getSurveyStatusActions(survey.status).some((change) => change.action === action)
    ? null
    : "not_applicable";
};

/** A selected survey as the Survey list knows it. */
export interface TBulkActionSelectedSurvey extends TBulkActionSurvey {
  id: string;
  name: string;
  canWrite: boolean;
}

export interface TBulkActionPlan {
  affected: TBulkActionSelectedSurvey[];
  skipped: { survey: TBulkActionSelectedSurvey; reason: TSurveyBulkActionSkipReason }[];
  /** Why the action cannot be used at all: no selected survey would change. */
  unavailableReason: TSurveyBulkActionSkipReason | null;
}

export const planBulkAction = (
  action: TSurveyBulkActionKind,
  surveys: TBulkActionSelectedSurvey[]
): TBulkActionPlan => {
  const plan: TBulkActionPlan = { affected: [], skipped: [], unavailableReason: null };
  for (const survey of surveys) {
    const reason = getBulkActionSkipReason(action, survey, survey.canWrite);
    if (reason) plan.skipped.push({ survey, reason });
    else plan.affected.push(survey);
  }
  if (plan.affected.length > 0) return plan;
  const reasons = new Set(plan.skipped.map(({ reason }) => reason));
  const [sharedReason = "not_applicable"] = reasons;
  return { ...plan, unavailableReason: reasons.size === 1 ? sharedReason : "not_applicable" };
};
