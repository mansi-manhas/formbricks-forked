import "server-only";
import { prisma } from "@formbricks/database";
import { type JobHandler, type TSurveyBulkActionJobData, putJobBackFirst } from "@formbricks/jobs";
import { logger } from "@formbricks/logger";
import type { TSurveyStatus } from "@formbricks/types/surveys/types";
import { withAuthorizationSurface } from "@/lib/authorization/context";
import { loggableError } from "@/lib/utils/loggable-error";
import { mapWithConcurrency } from "@/lib/utils/map-with-concurrency";
import { beginExport, completeExport, failExport } from "./complete-export";
import { BULK_ACTION_HEARTBEAT_INTERVAL_MS, BULK_ACTION_ITEM_CONCURRENCY } from "./constants";
import { getBulkActionSkipReason } from "./eligibility";
import { failBulkAction } from "./fail-bulk-action";
import {
  BULK_ACTION_ITEM_RUNNERS,
  type TBulkActionItemRunner,
  type TBulkActionItemRunners,
} from "./item-runners";
import type { TBulkExport, TBulkExportOpener } from "./run-export";
import {
  BULK_ACTION_ACTIVE_STATUSES,
  type TSurveyBulkActionItemResult,
  type TSurveyBulkActionKind,
} from "./types";

/**
 * Works through one bulk action. Each survey is settled on its own, so a failure never undoes or stops the
 * others, and a worker that takes over after a crash or a deploy goes on with the surveys that are left. An
 * export makes one file, so there it starts over.
 *
 * A survey whose change threw stays started, and the job's next attempt tries it again. Only the last attempt
 * settles it as failed.
 *
 * Every write names the dispatch it belongs to, so a worker the reconcile job has replaced writes nothing.
 */

interface TBulkActionItem {
  id: string;
  surveyId: string;
  /** Another worker had started on this survey, so the change may already be made. */
  wasStarted: boolean;
}

const hasReachedTarget = (
  action: TSurveyBulkActionKind,
  survey: { status: TSurveyStatus; archivedAt: Date | null } | null
): boolean => {
  switch (action) {
    case "delete":
      return survey === null;
    case "archive":
      return Boolean(survey?.archivedAt);
    case "pause":
      return survey?.status === "paused" && !survey.archivedAt;
    case "close":
      return survey?.status === "completed" && !survey.archivedAt;
    case "export":
      return false;
  }
  throw new Error("Unhandled bulk action", { cause: action satisfies never });
};

const runItem = async (
  item: TBulkActionItem,
  action: { id: string; workspaceId: string; requestedById: string; action: TSurveyBulkActionKind },
  runner: TBulkActionItemRunner
): Promise<TSurveyBulkActionItemResult> => {
  const survey = await prisma.survey.findFirst({
    where: { id: item.surveyId, workspaceId: action.workspaceId },
    select: { status: true, archivedAt: true, updatedAt: true },
  });
  if (item.wasStarted && hasReachedTarget(action.action, survey)) return { outcome: "succeeded" };
  if (!survey) return { outcome: "failed", reason: "not_found" };

  // Read-only surveys were settled when the action was stored. A right lost since is the runner's to find.
  const skipReason = getBulkActionSkipReason(action.action, survey, true);
  if (skipReason) return { outcome: "skipped", reason: skipReason };

  return withAuthorizationSurface("api_v3", () =>
    runner({
      surveyId: item.surveyId,
      survey,
      bulkActionId: action.id,
      workspaceId: action.workspaceId,
      authentication: {
        user: { id: action.requestedById },
        expires: new Date(Date.now() + 60 * 60_000).toISOString(),
      },
    })
  );
};

/**
 * What carries out the action on each survey, and the file of an export. Null when another worker has taken the
 * export over.
 */
const openRunner = async (
  runners: TBulkActionItemRunners,
  action: Omit<Parameters<TBulkExportOpener>[0], "storageKey"> & { action: TSurveyBulkActionKind },
  data: TSurveyBulkActionJobData
): Promise<{ runner: TBulkActionItemRunner; exportFile: TBulkExport | null } | null> => {
  if (action.action !== "export") {
    const runner = runners[action.action];
    return runner ? { runner, exportFile: null } : null;
  }
  const storageKey = await beginExport(data);
  if (storageKey === null || !runners.export) return null;
  const exportFile = runners.export({ ...action, storageKey });
  return { runner: exportFile.addSurvey, exportFile };
};

const completeAction = async (
  { bulkActionId, workspaceId, dispatchCount }: TSurveyBulkActionJobData,
  exportFile: TBulkExport | null
): Promise<void> => {
  if (exportFile) return completeExport({ bulkActionId, workspaceId, dispatchCount }, exportFile);
  await prisma.surveyBulkAction.updateMany({
    where: { id: bulkActionId, workspaceId, dispatchCount, status: "running" },
    data: { status: "completed", finishedAt: new Date() },
  });
};

export const createBulkActionProcessor =
  (runners: TBulkActionItemRunners): JobHandler<TSurveyBulkActionJobData> =>
  async (data, context) => {
    const { bulkActionId, workspaceId, dispatchCount } = data;
    const logContext = { ...data, attempt: context.attempt, jobId: context.jobId };
    const running = { id: bulkActionId, workspaceId, dispatchCount, status: "running" } as const;

    const action = await prisma.surveyBulkAction.findFirst({
      where: { id: bulkActionId, workspaceId },
      select: {
        id: true,
        workspaceId: true,
        requestedById: true,
        action: true,
        exportFormat: true,
        createdAt: true,
        startedAt: true,
      },
    });
    if (!action) return;

    // `running` can be claimed too: it is what a retry or a hand-over finds.
    const now = new Date();
    const claimed = await prisma.surveyBulkAction.updateMany({
      where: { ...running, status: { in: [...BULK_ACTION_ACTIVE_STATUSES] } },
      data: { status: "running", heartbeatAt: now, startedAt: action.startedAt ?? now },
    });
    if (claimed.count === 0) {
      logger.info(logContext, "Bulk survey action was settled or dispatched again; skipping");
      return;
    }

    const { requestedById } = action;
    if (requestedById === null) return failBulkAction(data, "requester_gone");
    if (!runners[action.action]) return failBulkAction(data, "unsupported_action");

    let exportFile: TBulkExport | null = null;
    let isReplaced = false;
    const heartbeat = setInterval(() => {
      prisma.surveyBulkAction
        .updateMany({ where: running, data: { heartbeatAt: new Date() } })
        .then(({ count }) => {
          isReplaced ||= count === 0;
        })
        .catch((error: unknown) => {
          logger.warn({ ...logContext, err: loggableError(error) }, "Bulk survey action heartbeat failed");
        });
    }, BULK_ACTION_HEARTBEAT_INTERVAL_MS);

    const writeItem = async (
      id: string,
      update: Parameters<typeof prisma.surveyBulkActionItem.updateMany>[0]["data"]
    ): Promise<boolean> => {
      const written = await prisma.surveyBulkActionItem.updateMany({
        where: { id, outcome: { in: ["pending", "running"] }, bulkAction: running },
        data: update,
      });
      if (written.count === 0) isReplaced = true;
      return written.count > 0;
    };

    try {
      const opened = await openRunner(runners, action, data);
      if (!opened) return;
      const { runner } = opened;
      exportFile = opened.exportFile;

      const items = await prisma.surveyBulkActionItem.findMany({
        where: { bulkActionId, outcome: { in: ["pending", "running"] } },
        select: { id: true, surveyId: true, outcome: true },
        orderBy: { position: "asc" },
      });

      let left = items.length;
      const retryCauses: Error[] = [];
      await mapWithConcurrency(items, BULK_ACTION_ITEM_CONCURRENCY, async ({ id, surveyId, outcome }) => {
        if (isReplaced || context.isStopping?.()) return;
        if (!(await writeItem(id, { outcome: "running" }))) return;

        let result: TSurveyBulkActionItemResult;
        try {
          result = await runItem(
            { id, surveyId, wasStarted: outcome === "running" },
            { ...action, requestedById },
            runner
          );
        } catch (error) {
          logger.error(
            { ...logContext, surveyId, err: loggableError(error) },
            "Bulk survey action item failed"
          );
          if (context.attempt < context.maxAttempts) {
            retryCauses.push(error instanceof Error ? error : new Error(String(error)));
            return;
          }
          result = { outcome: "failed", reason: "unexpected" };
        }

        const settled = await writeItem(id, { ...result, finishedAt: new Date() });
        if (settled) left--;
      });

      if (isReplaced) {
        logger.info(logContext, "Bulk survey action was taken over by another worker; stopping");
        return;
      }
      if (retryCauses[0]) throw retryCauses[0];
      if (left > 0) return putJobBackFirst();
      await completeAction(data, exportFile);
    } catch (error) {
      if (context.attempt < context.maxAttempts) throw error;
      logger.error({ ...logContext, err: loggableError(error) }, "Bulk survey action failed");
      if (exportFile) await failExport(data, exportFile, "unexpected");
      else await failBulkAction(data, "unexpected");
    } finally {
      clearInterval(heartbeat);
      await exportFile?.discard();
    }
  };

export const processBulkActionJob = createBulkActionProcessor(BULK_ACTION_ITEM_RUNNERS);
