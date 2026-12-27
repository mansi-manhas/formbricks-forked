import "server-only";
import { prisma } from "@formbricks/database";
import type { Prisma } from "@formbricks/database/prisma";
import { logger } from "@formbricks/logger";
import { deleteFile } from "@formbricks/storage";
import { getJobsQueueingConfig } from "@/lib/jobs/config";
import { isNewReleaseWorkEnabled } from "@/lib/upgrade/compatibility";
import { loggableError } from "@/lib/utils/loggable-error";
import {
  BULK_ACTION_DISMISSED_RETENTION_MS,
  BULK_ACTION_MAX_DISPATCHES,
  BULK_ACTION_MAX_QUEUED_MS,
  BULK_ACTION_RECONCILE_BATCH,
  BULK_ACTION_REDISPATCH_AFTER_MS,
  BULK_ACTION_UNDISMISSED_RETENTION_MS,
  BULK_EXPORT_NOTIFY_AFTER_MS,
  BULK_EXPORT_TTL_MS,
} from "./constants";
import { failBulkAction } from "./fail-bulk-action";
import { notifyBulkExportRequester } from "./notify-requester";
import { dispatchBulkAction } from "./service";

/**
 * Keeps bulk survey actions from getting stuck, and their rows from piling up. Runs every minute. Every step
 * handles a bounded batch and may overlap with another run or a working job.
 */

/**
 * Actions whose worker went silent, or that no worker has started.
 *
 * A silent worker is replaced under a new dispatch number, three times at most. An action still queued is only
 * queued again under the number it has: that changes nothing while its job is waiting for a free worker.
 */
const resumeLostActions = async (now: number): Promise<void> => {
  if (!getJobsQueueingConfig().enabled || !(await isNewReleaseWorkEnabled())) return;

  const silentSince = new Date(now - BULK_ACTION_REDISPATCH_AFTER_MS);
  // `updatedAt` moves with every dispatch, so a new one gets the same time to start as the first.
  const isLost = {
    updatedAt: { lt: silentSince },
    OR: [{ status: "queued" }, { status: "running", heartbeatAt: { lt: silentSince } }],
  } satisfies Prisma.SurveyBulkActionWhereInput;

  const lost = await prisma.surveyBulkAction.findMany({
    where: isLost,
    select: { id: true, workspaceId: true, dispatchCount: true, status: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: BULK_ACTION_RECONCILE_BATCH,
  });

  for (const row of lost) {
    try {
      const isQueued = row.status === "queued";
      const isHopeless = isQueued
        ? row.createdAt.getTime() < now - BULK_ACTION_MAX_QUEUED_MS
        : row.dispatchCount + 1 >= BULK_ACTION_MAX_DISPATCHES;
      if (isHopeless) {
        await failBulkAction(
          { bulkActionId: row.id, workspaceId: row.workspaceId, dispatchCount: row.dispatchCount },
          "interrupted",
          { status: row.status, AND: [isLost] }
        );
        continue;
      }
      const dispatchCount = isQueued ? row.dispatchCount : row.dispatchCount + 1;
      // Compare-and-set on what was read, so two overlapping runs queue one job, not two.
      const claimed = await prisma.surveyBulkAction.updateMany({
        where: { id: row.id, dispatchCount: row.dispatchCount, status: row.status, AND: [isLost] },
        data: { dispatchCount, updatedAt: new Date() },
      });
      if (claimed.count === 0) continue;
      await dispatchBulkAction({ id: row.id, workspaceId: row.workspaceId, dispatchCount });
    } catch (error) {
      logger.warn({ bulkActionId: row.id, err: loggableError(error) }, "Failed to resume bulk survey action");
    }
  }
};

/** The files of expired exports, and those a failed one left behind. */
const deleteExportFiles = async (now: number): Promise<void> => {
  const rows = await prisma.surveyBulkAction.findMany({
    where: {
      storageKey: { not: null },
      OR: [{ status: "completed", expiresAt: { lt: new Date(now) } }, { status: "failed" }],
    },
    select: { id: true, storageKey: true },
    // The least recently tried first, so files that storage refuses to delete do not hold up the rest.
    orderBy: { updatedAt: "asc" },
    take: BULK_ACTION_RECONCILE_BATCH,
  });
  for (const { id, storageKey } of rows) {
    if (!storageKey) continue;
    const deleted = await deleteFile(storageKey);
    if (!deleted.ok) logger.warn({ bulkActionId: id }, "Failed to delete bulk export file; will retry");
    await prisma.surveyBulkAction.updateMany({
      where: { id },
      data: deleted.ok ? { storageKey: null } : { updatedAt: new Date() },
    });
  }
};

/** Exports whose notify job was lost, or that ended here. After a day the news is no use. */
const sendLostEmails = async (now: number): Promise<void> => {
  const rows = await prisma.surveyBulkAction.findMany({
    where: {
      action: "export",
      status: { in: ["completed", "failed"] },
      seenAt: null,
      notifiedAt: null,
      finishedAt: { gt: new Date(now - BULK_EXPORT_TTL_MS), lt: new Date(now - BULK_EXPORT_NOTIFY_AFTER_MS) },
    },
    select: { id: true, workspaceId: true },
    orderBy: { finishedAt: "asc" },
    take: BULK_ACTION_RECONCILE_BATCH,
  });
  for (const { id, workspaceId } of rows) {
    await notifyBulkExportRequester({ bulkActionId: id, workspaceId });
  }
};

const deleteOldActions = async (now: number): Promise<void> => {
  const old = await prisma.surveyBulkAction.findMany({
    where: {
      status: { in: ["completed", "failed"] },
      // An export's file goes first: its row is the only record of where the file is.
      storageKey: null,
      OR: [
        { dismissedAt: { lt: new Date(now - BULK_ACTION_DISMISSED_RETENTION_MS) } },
        { finishedAt: { lt: new Date(now - BULK_ACTION_UNDISMISSED_RETENTION_MS) } },
      ],
    },
    select: { id: true },
    take: BULK_ACTION_RECONCILE_BATCH,
  });
  if (old.length === 0) return;
  await prisma.surveyBulkAction.deleteMany({ where: { id: { in: old.map(({ id }) => id) } } });
};

export const reconcileBulkActions = async (): Promise<void> => {
  const now = Date.now();
  await resumeLostActions(now);
  await deleteExportFiles(now);
  await sendLostEmails(now);
  await deleteOldActions(now);
};
