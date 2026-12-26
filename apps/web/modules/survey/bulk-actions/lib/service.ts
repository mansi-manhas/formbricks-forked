import "server-only";
import { prisma } from "@formbricks/database";
import { isPrismaKnownRequestError } from "@formbricks/database/errors";
import type { Prisma } from "@formbricks/database/prisma";
import { PrismaErrorType } from "@formbricks/database/types/error";
import { enqueueSurveyBulkActionJob } from "@formbricks/jobs";
import { MAX_BULK_ACTIONS_SHOWN } from "./constants";
import {
  BULK_ACTION_ACTIVE_STATUSES,
  type TSurveyBulkAction,
  type TSurveyBulkActionIssue,
  type TSurveyBulkActionKind,
  ZSurveyBulkActionBlockers,
  ZSurveyBulkActionFailureReason,
  ZSurveyBulkActionSkipReason,
} from "./types";

/**
 * Persistence for bulk survey actions. Every read and write is scoped by workspace and requester: only the
 * user who started an action may see or change it.
 */

interface TBulkActionScope {
  workspaceId: string;
  requestedById: string;
}

const bulkActionSelect = {
  id: true,
  action: true,
  exportFormat: true,
  status: true,
  totalCount: true,
  storageKey: true,
  createdAt: true,
  finishedAt: true,
  expiresAt: true,
} satisfies Prisma.SurveyBulkActionSelect;

type TBulkActionRow = Prisma.SurveyBulkActionGetPayload<{ select: typeof bulkActionSelect }>;

export const isBulkActionActive = (status: TBulkActionRow["status"]): boolean =>
  (BULK_ACTION_ACTIVE_STATUSES as readonly string[]).includes(status);

const ZIssueReason = ZSurveyBulkActionSkipReason.or(ZSurveyBulkActionFailureReason);

const listIssues = async (bulkActionIds: string[]): Promise<Map<string, TSurveyBulkActionIssue[]>> => {
  const issues = new Map<string, TSurveyBulkActionIssue[]>();
  if (bulkActionIds.length === 0) return issues;

  const items = await prisma.surveyBulkActionItem.findMany({
    where: { bulkActionId: { in: bulkActionIds }, outcome: { in: ["skipped", "failed"] } },
    select: {
      bulkActionId: true,
      surveyId: true,
      surveyName: true,
      outcome: true,
      reason: true,
      blockers: true,
    },
    orderBy: { position: "asc" },
  });

  for (const item of items) {
    const reason = ZIssueReason.safeParse(item.reason);
    const blockers = ZSurveyBulkActionBlockers.safeParse(item.blockers);
    const issue: TSurveyBulkActionIssue = {
      surveyId: item.surveyId,
      surveyName: item.surveyName,
      outcome: item.outcome === "skipped" ? "skipped" : "failed",
      reason: reason.success ? reason.data : "unexpected",
      blockers: blockers.success ? blockers.data : null,
    };
    const known = issues.get(item.bulkActionId);
    if (known) known.push(issue);
    else issues.set(item.bulkActionId, [issue]);
  }
  return issues;
};

const toBulkActions = async (rows: TBulkActionRow[]): Promise<TSurveyBulkAction[]> => {
  if (rows.length === 0) return [];
  const [counts, issues] = await Promise.all([
    prisma.surveyBulkActionItem.groupBy({
      by: ["bulkActionId", "outcome"],
      where: { bulkActionId: { in: rows.map(({ id }) => id) } },
      _count: { _all: true },
    }),
    listIssues(rows.filter(({ status }) => !isBulkActionActive(status)).map(({ id }) => id)),
  ]);

  const now = Date.now();
  return rows.map((row) => {
    const countOf = (outcomes: string[]) =>
      counts
        .filter(({ bulkActionId, outcome }) => bulkActionId === row.id && outcomes.includes(outcome))
        .reduce((sum, { _count }) => sum + _count._all, 0);

    return {
      id: row.id,
      action: row.action,
      format: row.exportFormat,
      status: row.status,
      totalCount: row.totalCount,
      doneCount: countOf(["succeeded", "skipped", "failed"]),
      succeededCount: countOf(["succeeded"]),
      issues: issues.get(row.id) ?? [],
      download:
        row.status === "completed" && row.expiresAt
          ? {
              expiresAt: row.expiresAt.toISOString(),
              expired: row.storageKey === null || row.expiresAt.getTime() <= now,
            }
          : null,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
    };
  });
};

/**
 * Stores a queued action with one item per selected survey, or answers null when the user already has one
 * running here. The migration's partial unique index makes that race-free.
 *
 * What the user may not touch is settled at once: an id they cannot see is not found and keeps no name, so
 * the result never tells a hidden survey from a missing one, and a survey they can only read is skipped.
 * A right lost later is a failure, which the worker finds.
 */
export const createBulkAction = async ({
  workspaceId,
  requestedById,
  action,
  exportFormat,
  surveyIds,
  visibleWhere,
  writableWhere,
}: TBulkActionScope & {
  action: TSurveyBulkActionKind;
  exportFormat: string | null;
  surveyIds: string[];
  visibleWhere: Prisma.SurveyWhereInput;
  /** Null when the user cannot write to the workspace at all. */
  writableWhere: Prisma.SurveyWhereInput | null;
}): Promise<{ id: string; workspaceId: string; dispatchCount: number } | null> => {
  const selected = { id: { in: surveyIds }, workspaceId };
  const [visible, writable] = await Promise.all([
    prisma.survey.findMany({ where: { ...selected, AND: [visibleWhere] }, select: { id: true, name: true } }),
    writableWhere && action !== "export"
      ? prisma.survey.findMany({ where: { ...selected, AND: [writableWhere] }, select: { id: true } })
      : [],
  ]);
  const names = new Map(visible.map(({ id, name }) => [id, name]));
  const writableIds = new Set(writable.map(({ id }) => id));
  const now = new Date();

  const items = surveyIds.map((surveyId, position) => {
    const surveyName = names.get(surveyId);
    if (surveyName === undefined) {
      return { surveyId, position, outcome: "failed" as const, reason: "not_found", finishedAt: now };
    }
    if (action !== "export" && !writableIds.has(surveyId)) {
      return {
        surveyId,
        surveyName,
        position,
        outcome: "skipped" as const,
        reason: "read_only",
        finishedAt: now,
      };
    }
    return { surveyId, surveyName, position };
  });

  try {
    return await prisma.surveyBulkAction.create({
      data: {
        workspaceId,
        requestedById,
        action,
        exportFormat,
        totalCount: surveyIds.length,
        items: { createMany: { data: items } },
      },
      select: { id: true, workspaceId: true, dispatchCount: true },
    });
  } catch (error) {
    if (isPrismaKnownRequestError(error, PrismaErrorType.UniqueConstraintViolation)) return null;
    throw error;
  }
};

export const dispatchBulkAction = async (row: {
  id: string;
  workspaceId: string;
  dispatchCount: number;
}): Promise<void> => {
  await enqueueSurveyBulkActionJob({
    bulkActionId: row.id,
    workspaceId: row.workspaceId,
    dispatchCount: row.dispatchCount,
  });
};

export const getBulkAction = async ({
  id,
  workspaceId,
  requestedById,
}: TBulkActionScope & { id: string }): Promise<TSurveyBulkAction | null> => {
  const row = await prisma.surveyBulkAction.findFirst({
    where: { id, workspaceId, requestedById },
    select: bulkActionSelect,
  });
  return row ? (await toBulkActions([row]))[0] : null;
};

/** The stored export behind a download, for the user who started it. */
export const getBulkExport = ({ id, workspaceId, requestedById }: TBulkActionScope & { id: string }) =>
  prisma.surveyBulkAction.findFirst({
    where: { id, workspaceId, requestedById, action: "export" },
    select: { id: true, status: true, storageKey: true, createdAt: true, expiresAt: true },
  });

/** The running action and the results not dismissed yet, newest first. */
export const listBulkActions = async ({
  workspaceId,
  requestedById,
}: TBulkActionScope): Promise<TSurveyBulkAction[]> =>
  toBulkActions(
    await prisma.surveyBulkAction.findMany({
      where: { workspaceId, requestedById, dismissedAt: null },
      select: bulkActionSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MAX_BULK_ACTIONS_SHOWN,
    })
  );

type TBulkActionUpdateResult = "ok" | "running" | "not_found";

/** Stamps a finished action once: a repeated call keeps the first time. */
const stampFinishedAction = async (
  { id, workspaceId, requestedById }: TBulkActionScope & { id: string },
  field: "seenAt" | "dismissedAt"
): Promise<TBulkActionUpdateResult> => {
  const scope = { id, workspaceId, requestedById };
  const stamped = await prisma.surveyBulkAction.updateMany({
    where: { ...scope, status: { in: ["completed", "failed"] }, [field]: null },
    data: { [field]: new Date() },
  });
  if (stamped.count > 0) return "ok";

  const row = await prisma.surveyBulkAction.findFirst({ where: scope, select: { status: true } });
  if (!row) return "not_found";
  return isBulkActionActive(row.status) ? "running" : "ok";
};

export const markBulkActionSeen = (target: TBulkActionScope & { id: string }) =>
  stampFinishedAction(target, "seenAt");

export const dismissBulkAction = (target: TBulkActionScope & { id: string }) =>
  stampFinishedAction(target, "dismissedAt");
