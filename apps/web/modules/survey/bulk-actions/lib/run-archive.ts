import "server-only";
import { archiveV3Survey } from "@/app/api/v3/surveys/lib/operations";
import type { TBulkActionItemRunner } from "./item-runners";
import { runSurveyOperation } from "./run-survey-operation";

export const runArchive: TBulkActionItemRunner = (item) =>
  runSurveyOperation(item, "archived", archiveV3Survey);
