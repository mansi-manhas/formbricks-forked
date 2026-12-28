import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@formbricks/database";
import type { Session } from "@formbricks/types/auth";
import { requireSessionWorkspaceAccess } from "@/app/api/v3/lib/auth";

export type TRequesterExportStatus = "ready" | "expired" | "failed" | "not_ready";

export interface TRequesterExport {
  id: string;
  workspaceId: string;
  status: TRequesterExportStatus;
  exportedCount: number;
  expiresAt: Date | null;
  displayTimeZone: string | null;
}

/**
 * The export an emailed link points at. Found only for the user who started it, and only while they can read
 * its workspace, which is what the download route asks for too.
 */
export const getRequesterExport = async (id: string, session: Session): Promise<TRequesterExport | null> => {
  const row = await prisma.surveyBulkAction.findFirst({
    where: { id, action: "export", requestedById: session.user.id },
    select: {
      workspaceId: true,
      status: true,
      storageKey: true,
      expiresAt: true,
      workspace: { select: { organization: { select: { displayTimeZone: true } } } },
      _count: { select: { items: { where: { outcome: "succeeded" } } } },
    },
  });
  if (!row) return null;

  const access = await requireSessionWorkspaceAccess(
    session,
    row.workspaceId,
    "read",
    randomUUID(),
    `/survey-exports/${id}`
  );
  if (access instanceof Response) return null;

  const getStatus = (): TRequesterExportStatus => {
    if (row.status === "failed") return "failed";
    if (row.status !== "completed" || !row.expiresAt) return "not_ready";
    return row.storageKey && row.expiresAt.getTime() > Date.now() ? "ready" : "expired";
  };
  return {
    id,
    workspaceId: row.workspaceId,
    status: getStatus(),
    exportedCount: row._count.items,
    expiresAt: row.expiresAt,
    displayTimeZone: row.workspace.organization.displayTimeZone,
  };
};
