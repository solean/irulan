// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ThemeProvider } from "../hooks/use-theme";
import { api } from "../lib/api";
import { SettingsPage } from "./SettingsPage";

const toast = vi.hoisted(() => vi.fn());
vi.mock("../hooks/use-toast", () => ({ useToast: () => toast }));
vi.mock("../lib/api", () => ({
  api: {
    getSettings: vi.fn(),
    listBookshelves: async () => ({ bookshelves: [] }),
    downloadLibraryBackup: vi.fn(),
    saveSmtpSettings: vi.fn(),
  },
}));

const settings = {
  databaseRecovery: null,
  defaultKindleEmail: null,
  smtp: {
    host: "example.invalid", user: "reader", from: "reader@example.invalid", secure: true,
    port: 465, configured: true, hasPassword: true, passwordSource: "app", source: "app",
  },
} as const;

let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  vi.mocked(api.getSettings).mockResolvedValue(settings);
  vi.mocked(api.saveSmtpSettings).mockResolvedValue(settings);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/settings#library-backup"]}>
        <ThemeProvider><SettingsPage /></ThemeProvider>
      </MemoryRouter>,
    );
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function button(text: string) {
  const result = Array.from(document.querySelectorAll("button")).find(b => b.textContent?.trim() === text);
  if (!result) throw new Error(`Missing ${text}`);
  return result;
}

const click = (label: string) => act(async () => button(label).click());

test("backup link focuses the section and a pending export excludes restore and mail changes", async () => {
  expect(document.activeElement?.id).toBe("library-backup");
  expect(document.querySelector("#smtp-host")).toBeNull();
  vi.mocked(api.downloadLibraryBackup).mockReturnValueOnce(new Promise(() => {}));
  await click("Download backup");
  expect(button("Restore from backup").disabled).toBe(true);
  expect(button("Edit").disabled).toBe(true);
});

test("cancel restores the password and focus, and removal is explicit on save", async () => {
  await click("Edit");
  expect(document.activeElement?.id).toBe("smtp-host");
  await click("Remove");
  await click("Cancel");
  expect(document.activeElement).toBe(button("Edit"));
  expect(api.saveSmtpSettings).not.toHaveBeenCalled();
  await click("Edit");
  expect(button("Save changes").disabled).toBe(true);
  await click("Change password");
  expect(document.activeElement?.id).toBe("smtp-password");
  await click("Cancel");
  await click("Remove");
  await click("Save changes");
  expect(api.saveSmtpSettings).toHaveBeenCalledWith(expect.objectContaining({ clearPassword: true, password: undefined }));
  expect(document.activeElement).toBe(button("Edit"));
});

test("failed saves leave edits and retry available", async () => {
  vi.mocked(api.saveSmtpSettings).mockRejectedValueOnce(new Error("Offline"));
  await click("Edit");
  await click("Remove");
  await click("Save changes");
  expect(button("Undo")).toBeTruthy();
  expect(button("Save changes").disabled).toBe(false);
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Offline" }));
});
