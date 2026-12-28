"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import {
  listBulkActions,
  startBulkAction,
  updateBulkAction,
} from "@/modules/survey/bulk-actions/lib/api-client";
import { bulkActionKeys } from "@/modules/survey/bulk-actions/lib/query";
import {
  type TSurveyBulkAction,
  type TSurveyBulkActionIssue,
  isBulkActionActive,
} from "@/modules/survey/bulk-actions/lib/types";
import { surveyKeys } from "@/modules/survey/list/lib/query";

const POLL_INTERVAL_MS = 1000;
const NO_ACTIONS: TSurveyBulkAction[] = [];

const isActive = ({ status }: TSurveyBulkAction): boolean => isBulkActionActive(status);

/**
 * The user's bulk actions in a workspace: the running one, whoever's tab started it, and the results not
 * dismissed yet. It polls only while one runs, and refreshes the Survey list when that one finishes.
 */
export const useBulkActions = ({
  workspaceId,
  onSettled,
}: {
  workspaceId: string;
  onSettled: (startedIds: string[], issues: TSurveyBulkActionIssue[]) => void;
}) => {
  const queryClient = useQueryClient();
  const queryKey = bulkActionKeys.list(workspaceId);
  const { data: actions = NO_ACTIONS } = useQuery({
    queryKey,
    queryFn: ({ signal }) => listBulkActions(workspaceId, signal),
    refetchInterval: (query) => (query.state.data?.some(isActive) ? POLL_INTERVAL_MS : false),
  });

  // What this tab has seen running, with the surveys when it started the action itself.
  const watched = useRef(new Map<string, string[]>());
  // Results the list has been refreshed for. One that is there on arrival counts too: the list came with the
  // page, and the action may have finished just after.
  const refreshedFor = useRef(new Set<string>());
  useEffect(() => {
    let needsRefresh = false;
    for (const action of actions) {
      const startedIds = watched.current.get(action.id);
      if (isActive(action)) {
        if (!startedIds) watched.current.set(action.id, []);
        continue;
      }
      if (startedIds) {
        watched.current.delete(action.id);
        onSettled(startedIds, action.issues);
      }
      if (!refreshedFor.current.has(action.id)) {
        refreshedFor.current.add(action.id);
        needsRefresh = true;
      }
    }
    if (needsRefresh) void queryClient.invalidateQueries({ queryKey: surveyKeys.lists() });
  }, [actions, onSettled, queryClient]);

  // An export nobody has seen the end of is emailed, so say when this page has shown it.
  const reported = useRef(new Set<string>());
  useEffect(() => {
    for (const action of actions) {
      if (action.action !== "export" || isActive(action) || reported.current.has(action.id)) continue;
      reported.current.add(action.id);
      // Not worth telling the user: at worst they also get the email.
      updateBulkAction({ workspaceId, bulkActionId: action.id, update: "seen" }).catch(() =>
        reported.current.delete(action.id)
      );
    }
  }, [actions, workspaceId]);

  const start = useMutation({
    mutationFn: startBulkAction,
    onSuccess: async (action, { surveyIds }) => {
      watched.current.set(action.id, surveyIds);
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<TSurveyBulkAction[]>(queryKey, (current = []) => [action, ...current]);
    },
    // Refused because one is running: another tab started it, so fetch it.
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });

  const dismiss = useMutation({
    mutationFn: (bulkActionId: string) =>
      updateBulkAction({ workspaceId, bulkActionId, update: "dismissed" }),
    onSuccess: async (_result, bulkActionId) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<TSurveyBulkAction[]>(queryKey, (current = []) =>
        current.filter(({ id }) => id !== bulkActionId)
      );
    },
  });

  return { actions, isRunning: actions.some(isActive), start, dismiss };
};
