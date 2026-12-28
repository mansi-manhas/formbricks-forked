import type { TFunction } from "i18next";
import { describe, expect, test } from "vitest";
import { getExportUnavailableText } from "./texts";

const t = ((key: string) => key) as TFunction;

describe("getExportUnavailableText", () => {
  test("is null when file storage is set up and nothing runs", () => {
    expect(getExportUnavailableText({ isStorageConfigured: true, isRunning: false }, t)).toBeNull();
  });

  test("names the running action", () => {
    expect(getExportUnavailableText({ isStorageConfigured: true, isRunning: true }, t)).toBe(
      "workspace.surveys.bulk_actions.unavailable_running"
    );
  });

  test.each([true, false])("names the missing file storage first, which waiting won't fix", (isRunning) => {
    expect(getExportUnavailableText({ isStorageConfigured: false, isRunning }, t)).toBe(
      "common.file_storage_not_set_up"
    );
  });
});
