/** Pure helpers, kept apart from the export so the `/storage` route can import them without the job queue. */

/** Under the workspace's prefix, so deleting the workspace deletes the file with it. */
export const buildBulkExportStorageKey = ({
  workspaceId,
  bulkActionId,
}: {
  workspaceId: string;
  bulkActionId: string;
}): string => `${workspaceId}/private/bulk-exports/${bulkActionId}.zip`;

const isExportPath = (path: string): boolean => path.startsWith("bulk-exports/");

/** The `[...filePath]` of a `/storage/{id}/private/...` request that names a bulk export, encoded or not. */
export const isBulkExportFilePath = (filePath: string): boolean => {
  if (isExportPath(filePath)) return true;
  try {
    return isExportPath(decodeURIComponent(filePath));
  } catch {
    // A stored name may hold a bare `%`, which does not decode and names no export.
    return false;
  }
};
