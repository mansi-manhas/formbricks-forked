"use client";

import type { OnChangeFn, RowSelectionState } from "@tanstack/react-table";
import { useCallback, useMemo, useState } from "react";
import {
  EMPTY_SELECTION,
  applyRowSelection,
  selectionForList,
  settleSelection,
} from "@/modules/survey/bulk-actions/lib/selection";
import type { TSurveyBulkActionIssue } from "@/modules/survey/bulk-actions/lib/types";

/** The surveys checked in the list. `listKey` stands for its filters, search and sort. */
export const useSurveySelection = (listKey: string) => {
  const [stored, setStored] = useState(EMPTY_SELECTION);
  const selection = selectionForList(stored, listKey);
  // Stored too, so going back to the earlier filters does not bring the old selection back.
  if (selection !== stored) setStored(selection);
  const { surveyIds } = selection;

  const rowSelection = useMemo<RowSelectionState>(
    () => Object.fromEntries(surveyIds.map((id) => [id, true])),
    [surveyIds]
  );
  const onRowSelectionChange = useCallback<OnChangeFn<RowSelectionState>>(
    (updater) =>
      setStored((current) => {
        const checked = Object.fromEntries(current.surveyIds.map((id) => [id, true]));
        const next = typeof updater === "function" ? updater(checked) : updater;
        return { ...current, surveyIds: applyRowSelection(current.surveyIds, next) };
      }),
    []
  );
  const clear = useCallback(() => setStored((current) => ({ ...current, surveyIds: [] })), []);
  const settle = useCallback(
    (startedIds: string[], issues: TSurveyBulkActionIssue[]) =>
      setStored((current) => ({
        ...current,
        surveyIds: settleSelection(current.surveyIds, startedIds, issues),
      })),
    []
  );

  return { surveyIds, rowSelection, onRowSelectionChange, clear, settle };
};
