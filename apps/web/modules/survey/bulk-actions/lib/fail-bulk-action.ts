import "server-only";
import { prisma } from "@formbricks/database";
import type { Prisma } from "@formbricks/database/prisma";
import { BULK_ACTION_ACTIVE_STATUSES } from "./types";

export type TBulkActionErrorCode =
  | "enqueue_failed"
  | "interrupted"
  | "nothing_exported"
  | "requester_gone"
  | "unexpected"
  | "unsupported_action";

/**
 * Gives up an action that has not finished, unless it was dispatched again since. The surveys it did not
 * reach are `interrupted`; those it did keep their outcome. An export that fails has no file, so there the
 * surveys it had added are `interrupted` too.
 */
export const failBulkAction = async (
  {
    bulkActionId,
    workspaceId,
    dispatchCount,
  }: {
    bulkActionId: string;
    workspaceId: string;
    dispatchCount: number;
  },
  errorCode: TBulkActionErrorCode,
  /** What must still hold when the action is given up. */
  condition: Prisma.SurveyBulkActionWhereInput = {}
): Promise<void> => {
  const finishedAt = new Date();
  await prisma.$transaction(async (tx) => {
    const failed = await tx.surveyBulkAction.updateMany({
      where: {
        ...condition,
        id: bulkActionId,
        workspaceId,
        dispatchCount,
        status: { in: [...BULK_ACTION_ACTIVE_STATUSES] },
      },
      data: { status: "failed", errorCode, finishedAt },
    });
    if (failed.count === 0) return;
    await tx.surveyBulkActionItem.updateMany({
      where: {
        bulkActionId,
        OR: [
          { outcome: { in: ["pending", "running"] } },
          { outcome: "succeeded", bulkAction: { action: "export" } },
        ],
      },
      data: { outcome: "failed", reason: "interrupted", finishedAt },
    });
  });
};
