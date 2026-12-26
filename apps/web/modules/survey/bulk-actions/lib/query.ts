export const bulkActionKeys = {
  all: ["surveyBulkActions"] as const,
  list: (workspaceId: string) => [...bulkActionKeys.all, "list", workspaceId] as const,
  preview: (workspaceId: string, surveyIds: string[]) =>
    [...bulkActionKeys.all, "preview", workspaceId, surveyIds] as const,
};
