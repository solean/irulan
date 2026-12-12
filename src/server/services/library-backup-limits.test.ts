import { readFile } from "node:fs/promises";

import JSZip from "jszip";
import { describe, expect, test, vi } from "vitest";

import * as client from "../db/client";
import { BackupEntryLimits, checkBackupArchiveSize, createLibraryBackup } from "./library-backup";

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

describe("library backup size limits", () => {
  test("accounts for the exact bytes sent to the ZIP writer", async () => {
    await client.initializeDatabase();
    client.ensureSchema();
    const add = vi.spyOn(BackupEntryLimits.prototype, "add");
    try {
      const backup = await createLibraryBackup();
      try {
        const zip = await JSZip.loadAsync(await readFile(backup.filePath));
        for (const name of ["manifest.json", "library.sqlite"]) {
          const bytes = await zip.file(name)?.async("nodebuffer");
          expect(add).toHaveBeenCalledWith(name, bytes?.length);
        }
      } finally {
        await backup.cleanup();
      }
    } finally {
      add.mockRestore();
      client.closeDatabase();
    }
  });

  test("counts the manifest against the entry limit", () => {
    const limits = new BackupEntryLimits();
    limits.add("manifest.json", 1);
    for (let i = 1; i < 100_000; i++) limits.add(String(i), 1);
    expect(() => limits.add("extra", 1)).toThrow("too many files");
  });

  test.each([
    ["manifest.json", 5 * MiB],
    ["library.sqlite", 8 * GiB],
  ] as const)("accepts the limit for %s and rejects one more byte", (name, limit) => {
    new BackupEntryLimits().add(name, limit);
    expect(() => new BackupEntryLimits().add(name, limit + 1)).toThrow("too large");
  });

  test("counts the manifest against the total expanded size", () => {
    const limits = new BackupEntryLimits();
    for (let i = 0; i < 4; i++) limits.add(String(i), 7.5 * GiB);
    expect(() => limits.add("manifest.json", 1)).toThrow("expanded backup");
  });

  test("rejects a finished ZIP above the upload limit", () => {
    checkBackupArchiveSize(25 * GiB);
    expect(() => checkBackupArchiveSize(25 * GiB + 1)).toThrow("too large");
  });
});
