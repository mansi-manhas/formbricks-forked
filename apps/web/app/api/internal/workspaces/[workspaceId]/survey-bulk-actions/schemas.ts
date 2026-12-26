import { z } from "zod";
import { ZId } from "@formbricks/types/common";
import { MAX_BULK_ACTION_SURVEYS } from "@/modules/survey/bulk-actions/lib/constants";
import { ZSurveyBulkActionKind } from "@/modules/survey/bulk-actions/lib/types";
import { SURVEY_EXPORT_FORMATS } from "@/modules/survey/export/lib/formats";
import { ZWorkspaceIdParams } from "../../schemas";

export const ZSurveyBulkActionParams = ZWorkspaceIdParams.extend({ bulkActionId: ZId }).strict();

/**
 * Bounds what is parsed at all. A selection over `MAX_BULK_ACTION_SURVEYS` gets its own answer, which names
 * the limit, so it has to pass here.
 */
const ZSurveyIds = z.array(ZId).max(MAX_BULK_ACTION_SURVEYS * 10);

export const ZSurveyBulkActionBody = z
  .object({
    action: ZSurveyBulkActionKind,
    format: z.enum(SURVEY_EXPORT_FORMATS).optional(),
    surveyIds: ZSurveyIds,
  })
  .strict()
  .refine(({ action, format }) => (action === "export") === (format !== undefined), {
    path: ["format"],
    error: "An export needs a format, and no other action takes one.",
  });

export const ZSurveyBulkActionPreviewBody = z.object({ surveyIds: ZSurveyIds }).strict();

export const ZSurveyBulkActionPatchBody = z.union([
  z.object({ seen: z.literal(true) }).strict(),
  z.object({ dismissed: z.literal(true) }).strict(),
]);
