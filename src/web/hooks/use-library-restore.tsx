import { type ChangeEvent, useRef, useState } from "react";

import { ConfirmModal } from "../components/modals";
import { api } from "../lib/api";
import { numberFormatter } from "../lib/format";
import { useToast } from "./use-toast";

export function useLibraryRestore(disabled: boolean) {
  const toast = useToast();
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [restoring, setRestoring] = useState(false);
  // The file outlives `restoreOpen` so the dialog copy holds still while it fades out.
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);

  const onChooseRestoreFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setRestoreFile(file);
    setRestoreOpen(true);
  };

  const onRestoreBackup = async (file: File) => {
    setRestoring(true);
    try {
      const result = await api.restoreLibraryBackup(file);
      toast({
        title: "Library restored",
        description: `${numberFormatter.format(result.bookCount)} ${result.bookCount === 1 ? "book was" : "books were"} restored. Reloading the library…`,
        variant: "success",
      });
      window.setTimeout(() => window.location.assign("/"), 400);
    } catch (requestError) {
      toast({
        title: "Could not restore backup",
        description:
          requestError instanceof Error
            ? requestError.message
            : "The current library was left unchanged.",
        variant: "error",
      });
      setRestoring(false);
      setRestoreOpen(false);
    }
  };

  const restoreDialog = (
    <>
      <input
        accept=".zip,application/zip"
        aria-label="Choose library backup"
        disabled={disabled || restoring}
        hidden
        onChange={onChooseRestoreFile}
        ref={restoreInputRef}
        type="file"
      />
      <ConfirmModal
        confirmLabel="Replace library"
        description={
          <>
            <strong className="font-semibold text-[var(--text-primary)]">{restoreFile?.name}</strong>{" "}
            will replace your current library, including books, shelves, settings, bookmarks,
            highlights, and notes. If the backup fails validation, your library is kept.
          </>
        }
        destructive
        eyebrow="Library backup"
        onClose={() => setRestoreOpen(false)}
        onConfirm={() => {
          if (restoreFile) void onRestoreBackup(restoreFile);
        }}
        open={restoreOpen}
        pending={restoring}
        pendingLabel={"Restoring\u2026"}
        title="Replace your library with this backup?"
      />
    </>
  );

  return {
    restoring,
    restoreOpen,
    restoreDialog,
    chooseBackup: () => restoreInputRef.current?.click(),
  };
}
