import { describe, expect, test } from "vitest";
import { getBulkActionProgress, summarizeBulkAction } from "./result-summary";
import type { TSurveyBulkAction, TSurveyBulkActionIssue } from "./types";

const issue = (
  surveyId: string,
  outcome: TSurveyBulkActionIssue["outcome"],
  reason: TSurveyBulkActionIssue["reason"]
): TSurveyBulkActionIssue => ({ surveyId, surveyName: surveyId, outcome, reason, blockers: null });

const action = (overrides: Partial<TSurveyBulkAction> = {}): TSurveyBulkAction => ({
  id: "bulk",
  action: "pause",
  format: null,
  status: "completed",
  totalCount: 5,
  doneCount: 5,
  succeededCount: 5,
  issues: [],
  download: null,
  createdAt: "2026-12-25T10:00:00.000Z",
  finishedAt: "2026-12-25T10:00:10.000Z",
  ...overrides,
});

describe("getBulkActionProgress", () => {
  test("gives the share that is done", () => {
    expect(getBulkActionProgress(action({ doneCount: 12, totalCount: 50 }))).toBe(0.24);
    expect(getBulkActionProgress(action({ doneCount: 0, totalCount: 0 }))).toBe(0);
  });
});

describe("summarizeBulkAction", () => {
  test("is a success when every survey was changed", () => {
    expect(summarizeBulkAction(action())).toMatchObject({
      tone: "success",
      skippedCount: 0,
      failedCount: 0,
      groups: [],
    });
  });

  test("groups surveys by reason, failures first", () => {
    const summary = summarizeBulkAction(
      action({
        succeededCount: 1,
        issues: [
          issue("a", "skipped", "not_applicable"),
          issue("b", "failed", "changed"),
          issue("c", "skipped", "not_applicable"),
          issue("d", "failed", "linked_creatives"),
        ],
      })
    );
    expect(summary).toMatchObject({ tone: "warning", skippedCount: 2, failedCount: 2 });
    expect(summary.groups.map(({ reason, issues }) => [reason, issues.map((i) => i.surveyId)])).toEqual([
      ["changed", ["b"]],
      ["linked_creatives", ["d"]],
      ["not_applicable", ["a", "c"]],
    ]);
  });

  test("is an error when nothing succeeded and something failed, or the action itself failed", () => {
    const failed = [issue("a", "failed", "unexpected")];
    expect(summarizeBulkAction(action({ succeededCount: 0, issues: failed })).tone).toBe("error");
    expect(summarizeBulkAction(action({ status: "failed" })).tone).toBe("error");
  });

  test("only skipped surveys are no failure", () => {
    const skipped = [issue("a", "skipped", "not_applicable")];
    expect(summarizeBulkAction(action({ succeededCount: 0, issues: skipped })).tone).toBe("warning");
  });
});
