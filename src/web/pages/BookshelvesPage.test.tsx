// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { api } from "../lib/api";
import { BookshelvesPage } from "./BookshelvesPage";

const toast = vi.hoisted(() => vi.fn());
vi.mock("../hooks/use-toast", () => ({ useToast: () => toast }));
vi.mock("../lib/api", () => ({
  api: {
    getSettings: async () => ({ smtp: { configured: true } }),
    listBookshelves: vi.fn(),
    updateBookshelf: vi.fn(),
    deleteBookshelf: vi.fn(),
    sendTestEmail: vi.fn(),
  },
}));

const first = { id: "a", name: "Fiction", bookCount: 3, kindleEmail: "a@example.com", createdAt: "" };
const second = { ...first, id: "b", name: "History", kindleEmail: null };
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function render(bookshelves = [first, second]) {
  vi.mocked(api.listBookshelves).mockResolvedValue({ bookshelves, libraryBookCount: 5 });
  await act(async () => root.render(<MemoryRouter><BookshelvesPage /></MemoryRouter>));
}

async function click(selector: string) {
  const button = document.querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error(selector);
  await act(async () => button.click());
}

function name() {
  const field = document.querySelector<HTMLInputElement>("#shelf-name");
  if (!field) throw new Error("Missing shelf name");
  return field;
}
async function rename(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(name(), value);
    name().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("switching editors and saving another shelf preserves the first draft", async () => {
  await render();
  expect(document.querySelector("form")).toBeNull();
  await click("#edit-shelf-a");
  await rename("Novels");
  await click("#edit-shelf-b");
  expect(document.querySelectorAll("form")).toHaveLength(1);
  expect(document.body.textContent).not.toContain("Send test email");
  await rename("Essays");
  vi.mocked(api.updateBookshelf).mockResolvedValue({ ...second, name: "Essays" });
  await click('button[type="submit"]');
  expect(api.updateBookshelf).toHaveBeenCalledWith("b", "Essays", null);
  expect(document.activeElement?.id).toBe("edit-shelf-b");
  await click("#edit-shelf-a");
  expect(name().value).toBe("Novels");
  await click("form button[type=button]");
  await click("#edit-shelf-a");
  expect(name().value).toBe("Fiction");
});

test("test feedback stays in the editor and the last shelf cannot be removed", async () => {
  await render([first]);
  vi.mocked(api.sendTestEmail).mockRejectedValueOnce(new Error("Offline")).mockResolvedValue({ ok: true });
  await click("#edit-shelf-a");
  expect(document.querySelector(".settings-bookshelf-remove")).toBeNull();
  await click('form [data-variant="ghost"]');
  expect(document.querySelector("form")?.textContent).toContain("Offline");
  await click('form [data-variant="ghost"]');
  expect(document.querySelector("form")?.textContent).toContain("accepted a test for a@example.com");
});

test("opening removal asks for confirmation and leaves membership untouched", async () => {
  await render();
  await click("#edit-shelf-b");
  await click(".settings-bookshelf-remove");
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("books stay in your library");
  expect(api.deleteBookshelf).not.toHaveBeenCalled();
});
