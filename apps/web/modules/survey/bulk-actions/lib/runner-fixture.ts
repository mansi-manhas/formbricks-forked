import { createId } from "@paralleldrive/cuid2";
import { prisma } from "@formbricks/database";
import type { Survey } from "@formbricks/database/prisma";
import type { JobExecutionContext } from "@formbricks/jobs";
import { TSurveyElementTypeEnum } from "@formbricks/types/surveys/constants";
import { synchronizeAuthzedIntegrationFixture } from "@/integration/authzed";
import { seedDashboardsFixture } from "@/integration/dashboards-fixture";
import { processBulkActionJob } from "./process-bulk-action";
import { createBulkAction } from "./service";
import type { TSurveyBulkActionKind } from "./types";

/** A status change validates the stored survey, so an empty one is refused. */
const createBlocks = () => [
  {
    id: createId(),
    name: "Block 1",
    elements: [
      {
        id: "satisfaction",
        type: TSurveyElementTypeEnum.OpenText,
        headline: { default: "What should we improve?" },
        required: true,
        inputType: "text" as const,
        charLimit: { enabled: false },
      },
    ],
  },
];

/** Runs whole bulk actions with the real runners, against real PostgreSQL and SpiceDB. */
export const seedRunnerFixture = async () => {
  const seeded = await seedDashboardsFixture();
  const { workspaceId, users } = seeded;

  const createSurveys = async (surveys: Partial<Pick<Survey, "name" | "status" | "archivedAt">>[]) => {
    const ids: string[] = [];
    for (const survey of surveys) {
      const { id } = await prisma.survey.create({
        data: {
          name: "Survey",
          type: "link",
          status: "inProgress",
          workspaceId,
          ownerId: users.owner,
          blocks: createBlocks(),
          ...survey,
        },
        select: { id: true },
      });
      ids.push(id);
    }
    await synchronizeAuthzedIntegrationFixture();
    return ids;
  };

  const start = async (
    action: TSurveyBulkActionKind,
    surveyIds: string[],
    { requestedById = users.editor, exportFormat = null as string | null } = {}
  ) => {
    const row = await createBulkAction({
      workspaceId,
      requestedById,
      action,
      exportFormat,
      surveyIds,
      visibleWhere: {},
      writableWhere: {},
    });
    return { bulkActionId: row!.id, workspaceId, dispatchCount: 0 };
  };

  const work = async (
    data: Awaited<ReturnType<typeof start>>,
    context: Partial<JobExecutionContext> = {}
  ) => {
    await processBulkActionJob(data, {
      attempt: 1,
      jobId: "job",
      jobName: "survey-bulk-action.process",
      maxAttempts: 1,
      queueName: "survey-bulk-actions",
      ...context,
    } satisfies JobExecutionContext);
    return prisma.surveyBulkActionItem.findMany({
      where: { bulkActionId: data.bulkActionId },
      orderBy: { position: "asc" },
      select: { surveyId: true, surveyName: true, outcome: true, reason: true, blockers: true },
    });
  };

  return { ...seeded, createSurveys, start, work };
};
