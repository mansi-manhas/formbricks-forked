import { describe, expect, test } from "vitest";
import { createExportFileNamer } from "./export-file-names";

const nameAll = (names: string[], extension = ".xlsx") => {
  const nameFile = createExportFileNamer(extension);
  return names.map((name) => nameFile(name));
};

describe("bulk export file names", () => {
  test("numbers surveys that share a name", () => {
    expect(nameAll(["NPS", "NPS", "Churn", "NPS"], ".formbricks.json")).toEqual([
      "NPS.formbricks.json",
      "NPS (2).formbricks.json",
      "Churn.formbricks.json",
      "NPS (3).formbricks.json",
    ]);
  });

  test("never takes a name another survey already has", () => {
    expect(nameAll(["NPS (2)", "NPS", "NPS"])).toEqual(["NPS (2).xlsx", "NPS.xlsx", "NPS (3).xlsx"]);
  });

  // Unzipping on Windows or macOS would overwrite one with the other.
  test("tells apart names that differ only in case or in how an accent is encoded", () => {
    expect(
      nameAll(["nps", "NPS", "Gr\u00f6\u00dfe", "Gro\u0308\u00dfe"]).map((name) => name.includes("(2)"))
    ).toEqual([false, true, false, true]);
  });

  test("keeps an unsafe name inside the archive, and names a survey whose name leaves nothing", () => {
    const names = nameAll(["../../etc/passwd", "a/b\\c:d", "///", "..."]);
    expect(names.every((name) => !/[/\\:]/.test(name) && !name.startsWith("."))).toBe(true);
    expect(names.slice(2)).toEqual(["survey.xlsx", "survey (2).xlsx"]);
  });

  test("keeps the number of a long name within the length a file system takes", () => {
    const names = nameAll(["\u00e9".repeat(300), "\u00e9".repeat(300)]);
    expect(names.every((name) => new TextEncoder().encode(name).length <= 255)).toBe(true);
    expect(names[1]).toMatch(/ \(2\)\.xlsx$/);
  });
});
