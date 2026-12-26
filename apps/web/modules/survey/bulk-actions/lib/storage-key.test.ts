import { describe, expect, test } from "vitest";
import { buildBulkExportStorageKey, isBulkExportFilePath } from "./storage-key";

describe("bulk export storage key", () => {
  test("lies under the workspace's prefix, on the path the storage route refuses", () => {
    const key = buildBulkExportStorageKey({ workspaceId: "ws1", bulkActionId: "bulk1" });
    expect(key).toBe("ws1/private/bulk-exports/bulk1.zip");
    expect(isBulkExportFilePath(key.replace("ws1/private/", ""))).toBe(true);
  });

  test.each([
    "bulk-exports/bulk1.zip",
    "bulk-exports%2Fbulk1.zip",
    "bulk-exports%2fbulk1.zip",
    "bulk%2Dexports/a.zip",
  ])("recognizes %s", (path) => {
    expect(isBulkExportFilePath(path)).toBe(true);
  });

  test.each(["surveys/s1/bulk-exports/a.zip", "bulk-exports.zip", "my-bulk-exports/a.zip", "100%.png"])(
    "leaves %s alone",
    (path) => {
      expect(isBulkExportFilePath(path)).toBe(false);
    }
  );
});
