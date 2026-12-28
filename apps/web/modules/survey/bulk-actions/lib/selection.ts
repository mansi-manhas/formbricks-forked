import { MAX_BULK_ACTION_SURVEYS } from "./constants";
import type { TSurveyBulkActionIssue } from "./types";

/** The selected surveys, and the filters, search and sort of the list they were selected in. */
export interface TSurveySelection {
  listKey: string;
  surveyIds: string[];
}

export const EMPTY_SELECTION: TSurveySelection = { listKey: "", surveyIds: [] };

/** The selection for the list on screen: another filter, search or sort starts an empty one. */
export const selectionForList = (selection: TSurveySelection, listKey: string): TSurveySelection =>
  selection.listKey === listKey ? selection : { listKey, surveyIds: [] };

/** The table's checked rows as the selection: in the order they were selected, and never over the limit. */
export const applyRowSelection = (selected: string[], checked: Record<string, boolean>): string[] => {
  const kept = selected.filter((id) => checked[id]);
  const added = Object.keys(checked).filter((id) => checked[id] && !kept.includes(id));
  return [...kept, ...added].slice(0, MAX_BULK_ACTION_SURVEYS);
};

/** After an action: the surveys it failed on stay selected for another try, and the others are let go. */
export const settleSelection = (
  selected: string[],
  startedIds: string[],
  issues: Pick<TSurveyBulkActionIssue, "surveyId" | "outcome">[]
): string[] => {
  const settled = new Set(startedIds);
  for (const { surveyId, outcome } of issues) {
    if (outcome === "failed") settled.delete(surveyId);
  }
  return selected.filter((id) => !settled.has(id));
};
