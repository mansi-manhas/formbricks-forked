import { prisma } from "@formbricks/database";
import type { TSurveyStatus } from "@formbricks/types/surveys/types";
import { createWorkspaceWithContactDirectory } from "@/integration/contact-directory-fixture";
import { resetDb } from "@/integration/reset-db";

/** Two workspaces of different organizations and two users, without the authorization graph. */
export const seedBulkActionFixture = async () => {
  await resetDb();
  const [organization, foreignOrganization, user, otherUser] = await Promise.all([
    prisma.organization.create({ data: { name: "Bulk" } }),
    prisma.organization.create({ data: { name: "Foreign" } }),
    prisma.user.create({ data: { name: "Requester", email: "requester@example.com" } }),
    prisma.user.create({ data: { name: "Colleague", email: "colleague@example.com" } }),
  ]);
  const { workspaceId } = await createWorkspaceWithContactDirectory(organization.id);
  const { workspaceId: foreignWorkspaceId } = await createWorkspaceWithContactDirectory(
    foreignOrganization.id
  );
  return { workspaceId, foreignWorkspaceId, userId: user.id, otherUserId: otherUser.id };
};

export const createSurveys = async (
  workspaceId: string,
  names: string[],
  data: { status?: TSurveyStatus; visibility?: "restricted" | "workspace" } = {}
): Promise<string[]> => {
  const surveys = await Promise.all(
    names.map((name) =>
      prisma.survey.create({
        data: { name, type: "link", status: "inProgress", workspaceId, ...data },
        select: { id: true },
      })
    )
  );
  return surveys.map(({ id }) => id);
};
