import type { TSurveyBulkAction, TSurveyBulkActionIssue } from "./types";

interface TBulkActionIssueGroup {
  outcome: TSurveyBulkActionIssue["outcome"];
  reason: TSurveyBulkActionIssue["reason"];
  issues: TSurveyBulkActionIssue[];
}

/** The share of an action's surveys that is done, from 0 to 1. */
export const getBulkActionProgress = ({
  doneCount,
  totalCount,
}: Pick<TSurveyBulkAction, "doneCount" | "totalCount">): number =>
  totalCount === 0 ? 0 : doneCount / totalCount;

const groupIssues = (issues: TSurveyBulkActionIssue[]): TBulkActionIssueGroup[] => {
  const groups = new Map<string, TBulkActionIssueGroup>();
  for (const issue of issues) {
    const group = groups.get(issue.reason);
    if (group) group.issues.push(issue);
    else groups.set(issue.reason, { outcome: issue.outcome, reason: issue.reason, issues: [issue] });
  }
  const all = [...groups.values()];
  return [
    ...all.filter(({ outcome }) => outcome === "failed"),
    ...all.filter(({ outcome }) => outcome === "skipped"),
  ];
};

/** What the result of a finished action says: how it went, and the surveys it left, by reason. */
export const summarizeBulkAction = (
  action: TSurveyBulkAction
): {
  tone: "success" | "warning" | "error";
  skippedCount: number;
  failedCount: number;
  groups: TBulkActionIssueGroup[];
} => {
  const failedCount = action.issues.filter(({ outcome }) => outcome === "failed").length;
  const skippedCount = action.issues.length - failedCount;
  const hasFailed = action.status === "failed" || (failedCount > 0 && action.succeededCount === 0);
  const partialTone = action.issues.length > 0 ? "warning" : "success";
  return {
    tone: hasFailed ? "error" : partialTone,
    skippedCount,
    failedCount,
    groups: groupIssues(action.issues),
  };
};
