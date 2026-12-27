import { z } from "zod";

export const ZSurveyBulkActionKind = z.enum(["pause", "close", "archive", "delete", "export"]);
export type TSurveyBulkActionKind = z.infer<typeof ZSurveyBulkActionKind>;

export type TSurveyBulkActionStatus = "queued" | "running" | "completed" | "failed";

export const BULK_ACTION_ACTIVE_STATUSES = ["queued", "running"] as const satisfies TSurveyBulkActionStatus[];

export const isBulkActionActive = (status: TSurveyBulkActionStatus): boolean =>
  BULK_ACTION_ACTIVE_STATUSES.some((active) => active === status);

export type TSurveyBulkActionOutcome = "pending" | "running" | "succeeded" | "skipped" | "failed";

export const ZSurveyBulkActionSkipReason = z.enum(["not_applicable", "already_archived", "read_only"]);
export type TSurveyBulkActionSkipReason = z.infer<typeof ZSurveyBulkActionSkipReason>;

export const ZSurveyBulkActionFailureReason = z.enum([
  "forbidden",
  "not_found",
  "changed",
  "linked_creatives",
  "interrupted",
  "unexpected",
]);
export type TSurveyBulkActionFailureReason = z.infer<typeof ZSurveyBulkActionFailureReason>;

/** The creatives that refused a delete: their first names, and how many there are. */
export const ZSurveyBulkActionBlockers = z.object({
  names: z.array(z.string()),
  total: z.number().int().nonnegative(),
});
export type TSurveyBulkActionBlockers = z.infer<typeof ZSurveyBulkActionBlockers>;

/** What became of one survey. */
export type TSurveyBulkActionItemResult =
  | { outcome: "succeeded" }
  | { outcome: "skipped"; reason: TSurveyBulkActionSkipReason }
  | { outcome: "failed"; reason: TSurveyBulkActionFailureReason; blockers?: TSurveyBulkActionBlockers };

export interface TSurveyBulkActionIssue {
  surveyId: string;
  /** Null when the requester could not see the survey. */
  surveyName: string | null;
  outcome: "skipped" | "failed";
  reason: TSurveyBulkActionSkipReason | TSurveyBulkActionFailureReason;
  blockers: TSurveyBulkActionBlockers | null;
}

/** An action as the routes answer it. */
export interface TSurveyBulkAction {
  id: string;
  action: TSurveyBulkActionKind;
  format: string | null;
  status: TSurveyBulkActionStatus;
  totalCount: number;
  doneCount: number;
  succeededCount: number;
  /** Filled once the action has finished. */
  issues: TSurveyBulkActionIssue[];
  download: { expiresAt: string; expired: boolean } | null;
  createdAt: string;
  finishedAt: string | null;
}

/** What a confirmation needs to know about one selected survey. */
export interface TSurveyBulkActionPreview {
  surveyId: string;
  /** All creatives that open it; `creatives` may name fewer. */
  creativeCount: number;
  creatives: { id: string; name: string }[];
  retentionExemptUntil: string | null;
}
