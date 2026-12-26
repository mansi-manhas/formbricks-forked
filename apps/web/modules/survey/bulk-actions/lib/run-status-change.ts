import "server-only";
import type { TSurveyStatus } from "@formbricks/types/surveys/types";
import { patchV3SurveyResponse } from "@/app/api/v3/surveys/lib/operations";
import type { TBulkActionItemRunner } from "./item-runners";
import { runSurveyOperation } from "./run-survey-operation";

/** Pauses or closes a survey. A change someone else made since it was read wins (409). */
export const runStatusChange =
  (status: Extract<TSurveyStatus, "paused" | "completed">): TBulkActionItemRunner =>
  (item) =>
    runSurveyOperation(item, "updated", (params) =>
      patchV3SurveyResponse({
        ...params,
        body: { status, updatedAt: item.survey.updatedAt.toISOString() },
      })
    );
