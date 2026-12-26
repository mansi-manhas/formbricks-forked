import { createMissingOverrideHandler } from "@/src/processors/missing-override";
import type { TSurveyBulkActionJobData, TSurveyBulkActionNotifyJobData } from "@/src/types";

/** Default handles for the bulk survey action jobs. The real ones live in `apps/web`. */
export const processSurveyBulkActionJob = createMissingOverrideHandler<TSurveyBulkActionJobData>(
  "bulk survey action",
  (data) => ({ bulkActionId: data.bulkActionId, workspaceId: data.workspaceId })
);

export const processSurveyBulkActionNotifyJob = createMissingOverrideHandler<TSurveyBulkActionNotifyJobData>(
  "bulk survey action notification",
  (data) => ({ bulkActionId: data.bulkActionId, workspaceId: data.workspaceId })
);
