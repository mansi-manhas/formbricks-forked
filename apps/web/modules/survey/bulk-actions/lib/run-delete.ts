import "server-only";
import { deleteV3Survey } from "@/app/api/v3/surveys/lib/operations";
import type { TBulkActionItemRunner } from "./item-runners";
import { runSurveyOperation } from "./run-survey-operation";

export const runDelete: TBulkActionItemRunner = (item) => runSurveyOperation(item, "deleted", deleteV3Survey);
