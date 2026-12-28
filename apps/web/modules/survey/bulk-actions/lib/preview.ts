import "server-only";
import { prisma } from "@formbricks/database";
import type { Prisma } from "@formbricks/database/prisma";
import { MAX_BULK_PREVIEW_CREATIVES } from "./constants";
import type { TSurveyBulkActionPreview } from "./types";

interface TBulkActionPreviewInput {
  organizationId: string;
  workspaceId: string;
  surveyIds: string[];
  visibleWhere: Prisma.SurveyWhereInput;
  includeCreatives: boolean;
}

const getCreatives = async (workspaceId: string, surveyIds: string[]) => {
  const where = { workspaceId, surveyId: { in: surveyIds }, archivedAt: null };
  const [creatives, counts] = await Promise.all([
    prisma.creative.findMany({
      where,
      select: { id: true, name: true, surveyId: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: MAX_BULK_PREVIEW_CREATIVES,
    }),
    prisma.creative.groupBy({ by: ["surveyId"], where, _count: { _all: true } }),
  ]);
  return { creatives, countBySurvey: new Map(counts.map((row) => [row.surveyId, row._count._all])) };
};

/**
 * What a confirmation says beyond the list itself: the creatives that open each survey, and until when a
 * retention exemption keeps it. Surveys the caller cannot see are left out.
 */
export const getBulkActionPreview = async ({
  organizationId,
  workspaceId,
  surveyIds,
  visibleWhere,
  includeCreatives,
}: TBulkActionPreviewInput): Promise<TSurveyBulkActionPreview[]> => {
  const surveys = await prisma.survey.findMany({
    where: { AND: [{ id: { in: surveyIds }, workspaceId }, visibleWhere] },
    select: { id: true },
  });
  const visibleIds = new Set(surveys.map(({ id }) => id));
  const ids = surveyIds.filter((id) => visibleIds.has(id));

  const [{ creatives, countBySurvey }, exemptions] = await Promise.all([
    includeCreatives
      ? getCreatives(workspaceId, ids)
      : { creatives: [], countBySurvey: new Map<string | null, number>() },
    // Either kind of exemption holds the survey itself, so the one that ends last counts.
    prisma.retentionExemption.groupBy({
      by: ["surveyId"],
      where: { organizationId, surveyId: { in: ids }, revokedAt: null, until: { gt: new Date() } },
      _max: { until: true },
    }),
  ]);
  const exemptUntil = new Map(exemptions.map((row) => [row.surveyId, row._max.until]));

  return ids.map((surveyId) => ({
    surveyId,
    creativeCount: countBySurvey.get(surveyId) ?? 0,
    creatives: creatives
      .filter((creative) => creative.surveyId === surveyId)
      .map(({ id, name }) => ({ id, name })),
    retentionExemptUntil: exemptUntil.get(surveyId)?.toISOString() ?? null,
  }));
};
